// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  DataFetch,
  MediaFiles,
  RouteDownload,
  RouteDownloader,
  RouteDownloads,
  RouteOffer,
} from '@ridrs/contracts';

/** The kind of download this downloader fetches: a route's GPX (ADR 0153). */
export const KIND = 'ridrs-route';

/** A GPX comes in one quality: as its source serves it. */
const GPX = 'gpx';

/** The files of a route's folder, `videos/<offer id>/`. */
export const GPX_FILE = 'route.gpx';
export const SEGMENTS_FILE = 'segments.json';
/** The terrain around the route (ADR 0163), where its source has one. */
export const TERRAIN_FILE = 'terrain.pmtiles';
const PART_FILE = '.route.gpx.download';
const TERRAIN_PART_FILE = '.terrain.pmtiles.download';

type Availability = RouteOffer['availability'];

/** A stretch of a route as its source lists it: a video from `t_from_s` to `t_to_s` of it, or none. */
export interface Segment {
  readonly from_m: number;
  readonly to_m: number;
  readonly video: string | null;
  readonly t_from_s?: number;
  readonly t_to_s?: number;
  readonly at?: readonly [number, number];
}

/** A file a route's download takes besides its GPX: where it is, its size and hash. */
export interface RouteFile {
  readonly url: string;
  readonly size: number;
  readonly sha256: string;
}

/** A route's GPX as its source describes it, and its terrain where it has one. */
export interface GpxRoute {
  readonly id: string;
  readonly url: string;
  /** Bytes of the GPX alone. */
  readonly size: number;
  readonly sha256: string;
  readonly segments: readonly Segment[];
  readonly terrain?: RouteFile;
}

const isFile = (value: unknown): value is RouteFile => {
  const f = value as Partial<RouteFile> | null;
  return typeof f?.url === 'string' && typeof f.size === 'number' && typeof f.sha256 === 'string';
};

/** What downloading takes; a missing part makes every download refused with a reason. */
export interface GpxServices {
  readonly media?: MediaFiles;
  readonly fetch?: DataFetch;
}

const isSegment = (value: unknown): value is Segment => {
  const s = value as Partial<Segment> | null;
  return (
    typeof s?.from_m === 'number' &&
    typeof s.to_m === 'number' &&
    (s.video === null || typeof s.video === 'string')
  );
};

/** A route's GPX as its source describes it: `url`, `sha256` and its `segments`. None without them. */
export function toGpxRoute(route: RouteDownload): GpxRoute | undefined {
  const { url, sha256, segments, size, terrain } = route.details;
  if (typeof url !== 'string' || typeof sha256 !== 'string') return undefined;
  return {
    id: route.id,
    url,
    size: typeof size === 'number' ? size : route.size,
    sha256: sha256.toLowerCase(),
    segments: Array.isArray(segments) ? segments.filter(isSegment) : [],
    ...(isFile(terrain) ? { terrain: { ...terrain, sha256: terrain.sha256.toLowerCase() } } : {}),
  };
}

/** Bytes a route's download takes: its GPX and its terrain. */
const sizeOf = (route: GpxRoute) => route.size + (route.terrain?.size ?? 0);

const folderOf = (id: string) => `videos/${id}`;
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The SHA-256 of bytes, as lowercase hex. */
async function sha256Of(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * `segments.json` of a route's folder: the source's stretches of the route, for its world (phase 3
 * maps them onto the videos' time).
 */
export function segmentsFile(route: GpxRoute): Uint8Array {
  const body = {
    format: 'ridrs-route-segments',
    version: 1,
    route: route.id,
    segments: route.segments,
  };
  return new TextEncoder().encode(`${JSON.stringify(body, null, 2)}\n`);
}

/**
 * The GPX downloads of one source: which route is on the device, which is on its way and which
 * failed. `changed` is called with a route's id after every change of its state.
 */
export class GpxDownloads implements RouteDownloads {
  private routes = new Map<string, GpxRoute>();
  private readonly states = new Map<string, Availability>();
  private readonly running = new Map<string, AbortController>();

  constructor(
    private readonly services: GpxServices,
    private readonly changed: (id: string) => void,
  ) {}

  private set(id: string, state: Availability): void {
    this.states.set(id, state);
    this.changed(id);
  }

  /** A route on the device: its files, the terrain among them where it is there. */
  private ready(id: string, terrain: boolean): Availability {
    const { media } = this.services;
    const folder = folderOf(id);
    const url = (file: string) => (media as MediaFiles).url(`${folder}/${file}`);
    return {
      state: 'ready',
      ...(media
        ? {
            files: {
              [GPX_FILE]: url(GPX_FILE),
              [SEGMENTS_FILE]: url(SEGMENTS_FILE),
              ...(terrain ? { [TERRAIN_FILE]: url(TERRAIN_FILE) } : {}),
            },
          }
        : {}),
      removable: true,
    };
  }

  /** The source's routes; finds those new to it on the device, and gives them the source's current stretches. */
  async setRoutes(list: readonly RouteDownload[]): Promise<void> {
    const next = new Map(
      list.flatMap((route) => {
        const gpx = toGpxRoute(route);
        return gpx ? [[gpx.id, gpx] as const] : [];
      }),
    );
    const known = this.routes;
    this.routes = next;
    const { media } = this.services;
    for (const route of next.values()) {
      if (known.has(route.id) || this.states.get(route.id)?.state === 'fetching' || !media)
        continue;
      const folder = folderOf(route.id);
      const there = await media.exists(`${folder}/${GPX_FILE}`).catch(() => false);
      if (!there) continue;
      await media.write(`${folder}/${SEGMENTS_FILE}`, segmentsFile(route)).catch(() => undefined);
      const terrain = await media.exists(`${folder}/${TERRAIN_FILE}`).catch(() => false);
      this.set(route.id, this.ready(route.id, terrain));
    }
  }

  availability(id: string): Availability {
    const state = this.states.get(id);
    if (state) return state;
    const route = this.routes.get(id);
    return { state: 'fetchable', size: Math.max(1, route ? sizeOf(route) : 1) };
  }

  pictures(): { thumbnail?: string; tile?: string } {
    return {};
  }

  refusal(id: string, option?: string): string | undefined {
    if (!this.routes.has(id)) return `There is no route "${id}"`;
    if (option !== undefined && option !== GPX)
      return `There is no quality "${option}" of this route`;
    const { media, fetch } = this.services;
    if (!media || !fetch) return 'This app cannot download routes yet';
    return undefined;
  }

  async options(id: string) {
    const route = this.routes.get(id);
    const size = route ? sizeOf(route) : undefined;
    return [{ id: GPX, label: 'GPX', ...(size ? { size } : {}) }];
  }

  async fetch(id: string): Promise<void> {
    const route = this.routes.get(id);
    const { media, fetch } = this.services;
    if (!route || !media || !fetch || this.running.has(id)) return;
    const size = Math.max(1, sizeOf(route));
    const folder = folderOf(id);
    const parts = { gpx: `${folder}/${PART_FILE}`, terrain: `${folder}/${TERRAIN_PART_FILE}` };
    const abort = new AbortController();
    this.running.set(id, abort);
    this.set(id, { state: 'fetching', received: 0, size });
    /** Fetches one file to its part and checks it against the source's hash; `before` bytes came before it. */
    const take = async (file: RouteFile, part: string, before: number, what: string) => {
      await fetch.fetch(
        { url: file.url, target: part, expected: { size: file.size } },
        ({ received }) =>
          this.set(id, { state: 'fetching', received: Math.min(before + received, size), size }),
        abort.signal,
      );
      if ((await sha256Of(await media.read(part))) !== file.sha256) {
        throw new Error(`The ${what} that came is not the one of the catalog`);
      }
    };
    try {
      await take(route, parts.gpx, 0, 'GPX');
      // The terrain after the GPX (ADR 0163): the route is kept only with both.
      if (route.terrain) await take(route.terrain, parts.terrain, route.size, 'terrain');
      await media.write(`${folder}/${SEGMENTS_FILE}`, segmentsFile(route));
      if (route.terrain) await media.move(parts.terrain, `${folder}/${TERRAIN_FILE}`);
      await media.move(parts.gpx, `${folder}/${GPX_FILE}`);
      this.set(id, this.ready(id, route.terrain !== undefined));
    } catch (error) {
      if (!abort.signal.aborted) {
        // A file that is not the catalog's is not kept, nor the other one.
        for (const part of Object.values(parts)) await media.remove(part).catch(() => undefined);
      }
      if (abort.signal.aborted) this.set(id, { state: 'fetchable', size });
      else this.set(id, { state: 'failed', reason: reasonOf(error), size });
    } finally {
      this.running.delete(id);
    }
  }

  cancel(id: string): void {
    this.running.get(id)?.abort(new Error('cancelled'));
  }

  async remove(id: string): Promise<void> {
    const { media } = this.services;
    this.cancel(id);
    if (media) await media.remove(folderOf(id));
    this.states.delete(id);
    this.changed(id);
  }
}

/** The downloader of GPX routes (ADR 0153): each source that opens it gets its own downloads. */
export function gpxDownloader(services: GpxServices): RouteDownloader {
  return {
    kinds: [KIND],
    open: (changed) => new GpxDownloads(services, changed),
  };
}
