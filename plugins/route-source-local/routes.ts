// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  DataDrop,
  DataPick,
  DroppedFile,
  MediaFiles,
  PickedFile,
  RouteImport,
  RouteImportPreview,
  RouteOffer,
} from '@ridrs/contracts';
import { ROUTE_LANDSCAPE } from '@ridrs/contracts';
import { buildTrack, categoriseClimbs, decodeText, parseRouteLine, placeAt } from '@ridrs/ride';
import { z } from 'zod';

export const PLUGIN = 'route-source-local';

/** Every route lies in `videos/<plugin>/<route>/`, as a downloaded one of a source does. */
const FOLDER = `videos/${PLUGIN}`;
/** The routes and their facts, so that a start reads no GPX. */
const INDEX = `${FOLDER}/routes.json`;
/** The route's line in its folder, as `download-route-gpx` keeps a Scenic route's. */
export const ROUTE_FILE = 'route.gpx';

/** The extension of the files this plugin imports. */
export const EXTENSIONS = ['gpx'] as const;

/** A route's folder name: lower case letters and digits joined by `-`. */
const ROUTE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** m between two elevations of the profile its climbs and its ascent are read from. */
const SPACING = 25;
/** Elevations of a card's profile. */
const SPARKLINE = 200;

const climbSchema = z
  .object({
    category: z.enum(['HC', '1', '2', '3', '4']),
    start: z.number().nonnegative(),
    end: z.number().nonnegative(),
    gain: z.number().nonnegative(),
    grade: z.number(),
    summit: z.number(),
  })
  .strict();

const indexSchema = z
  .object({
    version: z.literal(1),
    routes: z.array(
      z
        .object({
          id: z.string().regex(ROUTE_ID),
          title: z.string().min(1),
          distance: z.number().nonnegative(),
          ascent: z.number().nonnegative(),
          sparkline: z.array(z.number()).min(2),
          climbs: z.array(climbSchema),
        })
        .strict(),
    ),
  })
  .strict();

type Stored = z.infer<typeof indexSchema>['routes'][number];

/** What a route's GPX says of it: its name, length, climb, profile and climbs. */
export interface RouteFacts {
  readonly title?: string;
  readonly distance: number;
  readonly ascent: number;
  readonly sparkline: readonly number[];
  readonly climbs: Stored['climbs'];
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

/**
 * The facts of a route's GPX: its length, the metres climbed between elevations `SPACING` m
 * apart, `SPARKLINE` elevations from start to end for its card and its categorised climbs
 * (ADR 0070). Throws for a GPX with fewer than two points.
 */
export function routeFacts(gpx: string): RouteFacts {
  const line = parseRouteLine(gpx);
  if (line.points.length < 2) throw new Error('The GPX has no track with two points or more');
  const track = buildTrack(line.points);
  const { length } = track;
  const elevationAt = (distance: number) => placeAt(track, distance).elevation;
  const elevations: number[] = [];
  for (let distance = 0; distance < length; distance += SPACING)
    elevations.push(elevationAt(distance));
  elevations.push(elevationAt(length));
  const ascent = elevations
    .slice(1)
    .reduce((sum, elevation, i) => sum + Math.max(0, elevation - (elevations[i] ?? 0)), 0);
  const climbs = categoriseClimbs({ spacing: SPACING, elevations }).map(
    ({ category, start, end, gain, grade, summit }) => ({
      category,
      start: Math.min(start, length),
      end: Math.min(end, length),
      gain,
      grade,
      summit,
    }),
  );
  return {
    ...(line.title ? { title: line.title } : {}),
    distance: round(length, 0),
    ascent: round(ascent, 0),
    sparkline: Array.from({ length: SPARKLINE }, (_, i) =>
      round(elevationAt((length * i) / (SPARKLINE - 1)), 1),
    ),
    climbs,
  };
}

/** A route's title from its file's name: `Oetztaler_Radmarathon.gpx` is `Oetztaler Radmarathon`. */
export function titleOf(fileName: string): string {
  return (
    fileName
      .replace(/\.gpx$/i, '')
      .replace(/[_]+/g, ' ')
      .trim() || 'Route'
  );
}

/** A route's folder name from its title: lower case letters and digits joined by `-`. */
export function slugOf(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'route';
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** What importing takes; without any of it the rider cannot import. */
export interface ImportServices {
  readonly media?: MediaFiles;
  readonly pick?: DataPick;
  /** Files dragged onto the window (ADR 0093). */
  readonly drop?: DataDrop;
}

/** Where the routes and the import go: the app state `route.offer` and `route.import` (ADR 0068). */
export interface ImportState {
  offer(id: string, offer: RouteOffer | undefined): void;
  importer(state: RouteImport | undefined): void;
}

/**
 * The routes a rider brought as GPX files (plans/routen-mit-videos.md, D6). `import` asks for a
 * GPX in the system's open dialog, or takes one dragged onto the window, and copies it as the
 * route's `route.gpx`; nothing else is written beside it. The route is then an offer of the kind
 * `route`, on this device and removable, ridden in the route world by its GPX.
 */
export class LocalRoutes {
  private routes: Stored[] = [];
  private services: ImportServices = {};
  private running: Promise<void> | undefined;
  private last: RouteImport = { kind: 'route', state: 'idle' };

  constructor(private readonly state: ImportState) {}

  /** Connects the services, offers the routes on the device and, if it can, the import. */
  async connect(services: ImportServices): Promise<void> {
    this.services = services;
    const { media } = services;
    if (!media) return;
    if (await media.exists(INDEX)) {
      const stored = indexSchema.safeParse(
        JSON.parse(new TextDecoder().decode(await media.read(INDEX))),
      );
      for (const route of stored.success ? stored.data.routes : []) {
        // A route whose GPX is gone is not offered, and leaves the index with the next save.
        if (await media.exists(`${FOLDER}/${route.id}/${ROUTE_FILE}`)) this.routes.push(route);
      }
    }
    for (const route of this.routes)
      this.state.offer(this.offerId(route.id), this.offerOf(media, route));
    if (services.pick || services.drop) this.state.importer(this.last);
  }

  /**
   * Asks for a GPX and imports it; resolves once the dialog closed, `false` when the rider
   * cancelled. With `file`, imports that file dragged onto the window instead (ADR 0093), and
   * with `move` removes it from where it lay once its route is imported. Refuses while an import
   * is on its way, or when this app cannot import.
   */
  async import(file?: string, move = false): Promise<boolean> {
    const { media, pick } = this.services;
    if (!media || (file === undefined && !pick)) throw new Error('This app cannot import routes');
    if (this.running) throw new Error('An import is on its way');
    const chosen =
      file === undefined
        ? await pick?.pick({ name: 'GPX', extensions: EXTENSIONS })
        : this.dropped(file);
    if (!chosen) return false;
    if (this.running) throw new Error('An import is on its way');
    const id = this.freeId(slugOf(titleOf(chosen.name)));
    this.set({ kind: 'route', state: 'importing', file: chosen.name });
    const listed = this.importingOffer(id, titleOf(chosen.name));
    this.state.offer(listed.id, listed);
    const moved = move && file !== undefined ? (chosen as DroppedFile) : undefined;
    this.running = this.run(media, chosen, id)
      .then(async (imported) => {
        if (imported && moved) await moved.removeOriginal();
      })
      .catch(() => undefined);
    return true;
  }

  /** What a GPX dragged onto the window would be as a route, or why it cannot be imported (ADR 0093). */
  async preview(file: string): Promise<RouteImportPreview> {
    const dropped = this.dropped(file);
    if (!/\.gpx$/i.test(dropped.name)) return { ok: false, reason: 'The file is no GPX' };
    const { bytes, entries } = await dropped.peek();
    if (entries) return { ok: false, reason: 'The file is no GPX' };
    if (!bytes) return { ok: false, reason: 'The GPX is too large for a preview' };
    try {
      const facts = routeFacts(decodeText(bytes));
      return {
        ok: true,
        preview: {
          kind: 'route',
          title: facts.title ?? titleOf(dropped.name),
          distance: facts.distance,
          ascent: facts.ascent,
          sparkline: [...facts.sparkline],
        },
      };
    } catch (error) {
      return { ok: false, reason: reasonOf(error) };
    }
  }

  /** Removes a route from the device and from the offers. */
  async remove(key: string): Promise<void> {
    const { media } = this.services;
    const route = this.routes.find((candidate) => this.offerId(candidate.id) === key);
    if (!media || !route) throw new Error(`There is no own route "${key}"`);
    this.routes = this.routes.filter((candidate) => candidate !== route);
    await this.save(media);
    await media.remove(`${FOLDER}/${route.id}`);
    this.state.offer(key, undefined);
  }

  /** Resolves once the import on its way, if any, is done or failed. */
  async settled(): Promise<void> {
    await this.running;
  }

  /** A file dragged onto the window, while the drag or its drop lasts. */
  private dropped(file: string): DroppedFile {
    const dropped = this.services.drop?.file(file);
    if (!dropped) throw new Error(`The dragged file "${file}" is gone`);
    return dropped;
  }

  private async run(media: MediaFiles, chosen: PickedFile, id: string): Promise<boolean> {
    const folder = `${FOLDER}/${id}`;
    let next: RouteImport;
    let offer: RouteOffer | undefined;
    try {
      await media.remove(folder);
      let stored: Stored;
      try {
        await chosen.copyTo(`${folder}/${ROUTE_FILE}`);
        const facts = routeFacts(decodeText(await media.read(`${folder}/${ROUTE_FILE}`)));
        stored = {
          id,
          title: facts.title ?? titleOf(chosen.name),
          distance: facts.distance,
          ascent: facts.ascent,
          sparkline: [...facts.sparkline],
          climbs: [...facts.climbs],
        };
      } catch (error) {
        await media.remove(folder);
        throw error;
      }
      this.routes.push(stored);
      await this.save(media);
      offer = this.offerOf(media, stored);
      next = { kind: 'route', state: 'idle' };
    } catch (error) {
      next = { kind: 'route', state: 'failed', file: chosen.name, reason: reasonOf(error) };
    }
    this.running = undefined;
    // The route listed while it was imported is ready now, or gone with the failure.
    this.state.offer(this.offerId(id), offer);
    this.set(next);
    return offer !== undefined;
  }

  /** `id`, or `id-2`, `id-3`, … when a route has it already. */
  private freeId(id: string): string {
    const taken = (candidate: string) => this.routes.some((route) => route.id === candidate);
    let free = id;
    for (let n = 2; taken(free); n += 1) free = `${id}-${n}`;
    return free;
  }

  private offerId(id: string): string {
    return `${PLUGIN}/${id}`;
  }

  /** A route while its GPX is copied: its file's name, no facts yet. */
  private importingOffer(id: string, title: string): RouteOffer {
    const offerId = this.offerId(id);
    return {
      id: offerId,
      kind: 'route',
      title,
      distance: 0,
      ascent: 0,
      tags: {},
      availability: { state: 'importing' },
      world: { landscape: ROUTE_LANDSCAPE, route: offerId },
    };
  }

  /** A route on the device: ready, with the URL of its GPX. */
  private offerOf(media: MediaFiles, route: Stored): RouteOffer {
    const id = this.offerId(route.id);
    return {
      id,
      kind: 'route',
      title: route.title,
      distance: route.distance,
      ascent: route.ascent,
      sparkline: [...route.sparkline],
      ...(route.climbs.length > 0 ? { climbs: route.climbs.map((climb) => ({ ...climb })) } : {}),
      tags: {},
      availability: {
        state: 'ready',
        files: { [ROUTE_FILE]: media.url(`${FOLDER}/${route.id}/${ROUTE_FILE}`) },
        removable: true,
      },
      world: { landscape: ROUTE_LANDSCAPE, route: id },
    };
  }

  private async save(media: MediaFiles): Promise<void> {
    const index = indexSchema.parse({ version: 1, routes: this.routes });
    await media.write(INDEX, new TextEncoder().encode(`${JSON.stringify(index)}\n`));
  }

  private set(state: RouteImport): void {
    this.last = state;
    this.state.importer(state);
  }
}
