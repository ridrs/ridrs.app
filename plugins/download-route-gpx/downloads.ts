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
const PART_FILE = '.route.gpx.download';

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

/** A route's GPX as its source describes it. */
export interface GpxRoute {
  readonly id: string;
  readonly url: string;
  readonly size: number;
  readonly sha256: string;
  readonly segments: readonly Segment[];
}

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
  const { url, sha256, segments } = route.details;
  if (typeof url !== 'string' || typeof sha256 !== 'string') return undefined;
  return {
    id: route.id,
    url,
    size: route.size,
    sha256: sha256.toLowerCase(),
    segments: Array.isArray(segments) ? segments.filter(isSegment) : [],
  };
}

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
  const body = { format: 'ridrs-route-segments', version: 1, route: route.id, segments: route.segments };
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

  private ready(id: string): Availability {
    const { media } = this.services;
    const folder = folderOf(id);
    return {
      state: 'ready',
      ...(media
        ? { files: { [GPX_FILE]: media.url(`${folder}/${GPX_FILE}`), [SEGMENTS_FILE]: media.url(`${folder}/${SEGMENTS_FILE}`) } }
        : {}),
      removable: true,
    };
  }

  /** The source's routes; finds those new to it on the device, and gives them the source's current stretches. */
  async setRoutes(list: readonly RouteDownload[]): Promise<void> {
    const next = new Map(list.flatMap((route) => {
      const gpx = toGpxRoute(route);
      return gpx ? [[gpx.id, gpx] as const] : [];
    }));
    const known = this.routes;
    this.routes = next;
    const { media } = this.services;
    for (const route of next.values()) {
      if (known.has(route.id) || this.states.get(route.id)?.state === 'fetching' || !media) continue;
      const folder = folderOf(route.id);
      const there = await media.exists(`${folder}/${GPX_FILE}`).catch(() => false);
      if (!there) continue;
      await media.write(`${folder}/${SEGMENTS_FILE}`, segmentsFile(route)).catch(() => undefined);
      this.set(route.id, this.ready(route.id));
    }
  }

  availability(id: string): Availability {
    const state = this.states.get(id);
    if (state) return state;
    return { state: 'fetchable', size: Math.max(1, this.routes.get(id)?.size ?? 1) };
  }

  pictures(): { thumbnail?: string; tile?: string } {
    return {};
  }

  refusal(id: string, option?: string): string | undefined {
    if (!this.routes.has(id)) return `There is no route "${id}"`;
    if (option !== undefined && option !== GPX) return `There is no quality "${option}" of this route`;
    const { media, fetch } = this.services;
    if (!media || !fetch) return 'This app cannot download routes yet';
    return undefined;
  }

  async options(id: string) {
    const size = this.routes.get(id)?.size;
    return [{ id: GPX, label: 'GPX', ...(size ? { size } : {}) }];
  }

  async fetch(id: string): Promise<void> {
    const route = this.routes.get(id);
    const { media, fetch } = this.services;
    if (!route || !media || !fetch || this.running.has(id)) return;
    const size = Math.max(1, route.size);
    const folder = folderOf(id);
    const part = `${folder}/${PART_FILE}`;
    const abort = new AbortController();
    this.running.set(id, abort);
    this.set(id, { state: 'fetching', received: 0, size });
    try {
      await fetch.fetch(
        { url: route.url, target: part, expected: { size: route.size } },
        ({ received }) => this.set(id, { state: 'fetching', received: Math.min(received, size), size }),
        abort.signal,
      );
      const bytes = await media.read(part);
      if ((await sha256Of(bytes)) !== route.sha256) {
        await media.remove(part).catch(() => undefined);
        throw new Error('The GPX that came is not the one of the catalog');
      }
      await media.write(`${folder}/${SEGMENTS_FILE}`, segmentsFile(route));
      await media.move(part, `${folder}/${GPX_FILE}`);
      this.set(id, this.ready(id));
    } catch (error) {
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
