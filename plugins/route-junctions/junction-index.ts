// SPDX-License-Identifier: AGPL-3.0-or-later

import type { MediaFiles, RouteJunction, RouteOffer } from '@ridrs/contracts';
import {
  besideControl,
  decodeText,
  entryNamed,
  findControl,
  findJunctions,
  type Junction,
  mergeJunctions,
  parseTimedTrack,
  plausibleTrack,
  type Track,
} from '@ridrs/ride';
import { z } from 'zod';

/** The landscape whose routes take part (ADR 0169, T1): the video world's. */
export const VIDEO_LANDSCAPE = 'ui-world-video/landscape';

/** The stored index, beside the routes in the media place. */
export const INDEX_FILE = 'videos/route-junctions.json';

/** Changes when junctions are found differently: a stored index of another version is found again. */
export const INDEX_VERSION = 1;

const junctionSchema = z
  .object({
    at: z.number(),
    options: z.array(
      z.object({ route: z.string(), entry: z.number(), side: z.enum(['left', 'right', 'straight']), remaining: z.number() }).strict(),
    ),
  })
  .strict();

const storedSchema = z
  .object({
    version: z.number(),
    /** The SHA-256 of each route's GPX, by its offer's key. */
    tracks: z.record(z.string(), z.string()),
    junctions: z.record(z.string(), z.array(junctionSchema)),
  })
  .strict();

type Stored = Omit<z.infer<typeof storedSchema>, 'junctions'> & {
  readonly junctions: Readonly<Record<string, readonly Junction[]>>;
};

/** A video route on the device that takes part: its offer's key and its media folder. */
export function routesTakingPart(offers: Iterable<RouteOffer>): string[] {
  return [...offers]
    .filter(
      (offer) =>
        offer.kind === 'video' &&
        offer.world.landscape === VIDEO_LANDSCAPE &&
        offer.availability.state === 'ready',
    )
    .map((offer) => offer.id)
    .sort();
}

/** Every route lies in `videos/<plugin>/<route>/`, as a downloaded one of a source does. */
const folderOf = (offer: string) => `videos/${offer}`;

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const toContract = (junctions: readonly Junction[]): RouteJunction[] =>
  junctions.map(({ at, options }) => ({
    at,
    options: options.map(({ route, entry, side, remaining }) => ({ offer: route, entry, side, remaining })),
  }));

export interface JunctionIndexPorts {
  /** Sets the junctions of a route, or removes its key. */
  readonly publish: (offer: string, junctions: readonly RouteJunction[] | undefined) => void;
  readonly log: (message: string, details?: unknown) => void;
}

/**
 * The junctions of every video route on the device (ADR 0169): found again for the routes whose
 * set of routes changed, kept in the media place with each track's hash, so that a start with the
 * same routes finds nothing again. One run at a time; a change during a run runs once more after.
 */
export class JunctionIndex {
  private media: MediaFiles | undefined;
  private routes: readonly string[] | undefined;
  private signature = '';
  private running: Promise<void> | undefined;
  private again = false;
  private stored: Stored | undefined;
  private published = new Set<string>();
  private readonly tracks = new Map<string, { hash: string; track: Track }>();
  /** How many routes the last run looked for junctions of, for the scenarios. */
  searched: readonly string[] = [];

  constructor(private readonly ports: JunctionIndexPorts) {}

  connect(media: MediaFiles | undefined): Promise<void> {
    this.media = media;
    return this.run();
  }

  /** The offers changed: a run when the routes taking part did. */
  offers(offers: Iterable<RouteOffer>): Promise<void> {
    const routes = routesTakingPart(offers);
    const signature = routes.join('\n');
    if (signature === this.signature) return this.running ?? Promise.resolve();
    this.signature = signature;
    this.routes = routes;
    return this.run();
  }

  /** Resolves when no run is going on. */
  async settled(): Promise<void> {
    while (this.running) await this.running;
  }

  private run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        try {
          await this.index();
        } catch (error) {
          this.ports.log('route-junctions: the index could not be made', error);
        }
      } while (this.again);
      this.running = undefined;
    })();
    return this.running;
  }

  private async readStored(media: MediaFiles): Promise<Stored | undefined> {
    try {
      if (!(await media.exists(INDEX_FILE))) return undefined;
      const stored = storedSchema.parse(JSON.parse(decodeText(await media.read(INDEX_FILE))));
      return stored.version === INDEX_VERSION ? stored : undefined;
    } catch {
      return undefined;
    }
  }

  private async loadTrack(media: MediaFiles, offer: string): Promise<{ hash: string; track: Track } | undefined> {
    const folder = folderOf(offer);
    const paths = (await media.entries(folder)).map(({ path }) => path);
    const read = (path: string) => media.read(`${folder}/${path}`);
    const found = await findControl(paths, read);
    const gpx = found ? entryNamed(paths, besideControl(found.path, found.control.gpx)) : undefined;
    if (!gpx) return undefined;
    const bytes = await read(gpx);
    const hash = await sha256(bytes);
    const known = this.tracks.get(offer);
    if (known?.hash === hash) return known;
    const points = parseTimedTrack(decodeText(bytes));
    if (points.length < 2) return undefined;
    const loaded = { hash, track: plausibleTrack(points).track };
    this.tracks.set(offer, loaded);
    return loaded;
  }

  private async index(): Promise<void> {
    const media = this.media;
    const routes = this.routes;
    if (!media || !routes) return;
    this.stored ??= await this.readStored(media);
    const before = this.stored;
    const loaded = new Map<string, { hash: string; track: Track }>();
    for (const offer of routes) {
      try {
        const track = await this.loadTrack(media, offer);
        if (track) loaded.set(offer, track);
      } catch (error) {
        this.ports.log(`route-junctions: the track of "${offer}" could not be read`, error);
      }
    }
    for (const offer of this.tracks.keys()) {
      if (!loaded.has(offer)) this.tracks.delete(offer);
    }
    const hashes = Object.fromEntries([...loaded].map(([offer, { hash }]) => [offer, hash]));
    /** Routes whose track is new or changed since the stored index. */
    const fresh = new Set([...loaded.keys()].filter((offer) => before?.tracks[offer] !== hashes[offer]));
    const others = (offer: string, among: Iterable<string>) =>
      [...among].filter((id) => id !== offer).map((id) => ({ id, track: (loaded.get(id) as { track: Track }).track }));
    const junctions: Record<string, Junction[]> = {};
    const searched: string[] = [];
    for (const [offer, { track }] of loaded) {
      const kept = before?.junctions[offer];
      if (fresh.has(offer) || !kept) {
        junctions[offer] = findJunctions(track, others(offer, loaded.keys()));
        searched.push(offer);
      } else {
        // Options onto routes that are gone or changed leave; changed and new routes are looked for.
        const still = kept
          .map(({ at, options }) => ({ at, options: options.filter((o) => loaded.has(o.route) && !fresh.has(o.route)) }))
          .filter(({ options }) => options.length > 0);
        const added = fresh.size > 0 ? findJunctions(track, others(offer, fresh)) : [];
        junctions[offer] = added.length > 0 ? mergeJunctions([...still, ...added]) : still;
        if (fresh.size > 0) searched.push(offer);
      }
    }
    this.searched = searched;
    const next: Stored = { version: INDEX_VERSION, tracks: hashes, junctions };
    if (JSON.stringify(next) !== JSON.stringify(before)) {
      await media.write(INDEX_FILE, new TextEncoder().encode(JSON.stringify(next)));
    }
    this.stored = next;
    for (const offer of this.published) {
      if (!loaded.has(offer)) this.ports.publish(offer, undefined);
    }
    for (const [offer, list] of Object.entries(junctions)) {
      this.ports.publish(offer, toContract(list));
    }
    this.published = new Set(loaded.keys());
  }
}
