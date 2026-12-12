// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { HttpClient, HttpResponse } from '@ridrs/contracts';
import type { RidrsWorld } from './world.ts';

/** Where the app finds ridrs Scenic (plugins/video-source-scenic): the scenarios answer it here. */
export const SCENIC = 'https://ridrs.app/scenic/';
export const RIDE_CATALOG = `${SCENIC}api/ride/v1/catalog.json`;

/** The ride catalog the simulated Scenic serves: taken from ridrs.app/scenic (README beside it). */
const CATALOG_FILE = resolve(import.meta.dirname, '../fixtures/scenic/ride-catalog.json');
/** A YouTube video as Scenic lists it in its catalog, with the source YouTube (ADR 0105). */
const YOUTUBE_FILE = resolve(import.meta.dirname, '../fixtures/scenic/youtube-ride.json');
/** A route ridden by its GPX as Scenic lists it in its catalog's `tracks` (ADR 0153), and its GPX. */
const GPX_ROUTE_FILE = resolve(import.meta.dirname, '../fixtures/scenic/gpx-route.json');
const GPX_ROUTE_GPX = resolve(import.meta.dirname, '../fixtures/scenic/gpx-route.gpx');
/** Where the simulated Scenic serves the GPX of a track `track-<n>`. */
const trackGpxUrl = (n: string) => `${SCENIC}api/tracks/${n}/route.gpx`;
/** Where the simulated Scenic serves the terrain of a track `track-<n>` (ADR 0163). */
const trackTerrainUrl = (n: string) => `${SCENIC}api/tracks/${n}/terrain.pmtiles`;
/** The terrain the simulated Scenic serves for the tracks that have one: that of tests/fixtures/terrain. */
const TERRAIN_FILE = resolve(import.meta.dirname, '../fixtures/terrain/terrain.pmtiles');
export const terrainBytes = () => new Uint8Array(readFileSync(TERRAIN_FILE));
/** The GPX of the invented track, as the simulated Scenic serves it. */
export const gpxRouteBytes = () => new Uint8Array(readFileSync(GPX_ROUTE_GPX));
/** Whether the simulated Scenic serves the tracks' GPX damaged: other bytes than the catalog's hash. */
const damaged = new Set<string>();
/** The files of the Van Gestel rides that Scenic serves under `vg/<slug>/`. */
const CONTENT = resolve(import.meta.dirname, '../../content/vangestel');

/**
 * The bytes ridrs Scenic serves at `url` for a file of a ride (`vg/<slug>/<path>`, any query), from
 * content/vangestel; none for any other URL.
 */
export function scenicFile(url: string): Uint8Array | undefined {
  const terrain = /^api\/tracks\/(\d+)\/terrain\.pmtiles(\?.*)?$/.exec(url.slice(SCENIC.length));
  if (url.startsWith(SCENIC) && terrain) {
    const bytes = terrainBytes();
    return damaged.has(url.split('?')[0] ?? '') ? bytes.slice(0, bytes.length - 20) : bytes;
  }
  const track = /^api\/tracks\/(\d+)\/route\.gpx(\?.*)?$/.exec(url.slice(SCENIC.length));
  if (url.startsWith(SCENIC) && track) {
    const bytes = gpxRouteBytes();
    return damaged.has(url.split('?')[0] ?? '') ? bytes.slice(0, bytes.length - 20) : bytes;
  }
  if (!url.startsWith(`${SCENIC}vg/`)) return undefined;
  const path = decodeURIComponent(new URL(url).pathname.slice(new URL(SCENIC).pathname.length + 3));
  const file = join(CONTENT, ...path.split('/'));
  return existsSync(file) ? new Uint8Array(readFileSync(file)) : undefined;
}

/**
 * ridrs Scenic for the scenarios, through `net.http`: its ride catalog with an ETag, `304` when asked
 * with the current one. It can be out of reach, routes can leave its catalog, and YouTube videos
 * can join it.
 */
export class SimulatedScenic {
  offline = false;
  readonly withdrawn = new Set<string>();
  /** YouTube videos the catalog lists besides the rides of the fixture, by their ids. */
  readonly youtube = new Set<string>();
  /** Routes ridden by their GPX the catalog lists (`tracks`), by their ids `track-<n>`: the invented one of the fixture. */
  readonly tracks = new Set<string>();
  /** Rides published only for routes (ADR 0176): the catalog lists them in `track_videos`, not in `routes`. */
  readonly routeOnly = new Set<string>();

  /** Tracks whose catalog entry lists their terrain (ADR 0163), by their ids. */
  readonly terrains = new Set<string>();

  /** Serves the terrain of the track `id` damaged from now on. */
  damageTerrain(id: string): void {
    damaged.add(trackTerrainUrl(id.replace(/^track-/, '')));
  }

  /** Serves the GPX of the track `id` damaged from now on. */
  damageGpx(id: string): void {
    damaged.add(trackGpxUrl(id.replace(/^track-/, '')));
  }
  readonly requests: {
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
  }[] = [];
  /** The ETag of each catalog served, in order. */
  readonly served: string[] = [];

  readonly http: HttpClient = {
    request: async (request): Promise<HttpResponse> => {
      this.requests.push({ url: request.url, headers: { ...(request.headers ?? {}) } });
      if (this.offline) throw new Error('ridrs.app: the network is not reachable');
      if (request.method !== 'GET' || request.url !== RIDE_CATALOG) {
        return { status: 404, headers: {}, body: '{"error":"not found"}' };
      }
      const catalog = JSON.parse(readFileSync(CATALOG_FILE, 'utf8')) as {
        sources: Record<string, unknown>;
        routes: { id: string; [field: string]: unknown }[];
      };
      catalog.routes = catalog.routes.filter((route) => !this.withdrawn.has(route.id));
      if (this.youtube.size > 0) {
        const { source, route } = JSON.parse(readFileSync(YOUTUBE_FILE, 'utf8')) as {
          source: unknown;
          route: { id: string; page: string; download: Record<string, unknown> };
        };
        catalog.sources.youtube = source;
        for (const id of this.youtube) {
          catalog.routes.push({
            ...route,
            id,
            page: `https://www.youtube.com/watch?v=${id}`,
            download: {
              ...route.download,
              url: `${SCENIC}api/videos/${id}/incyclist.zip`,
              video: id,
            },
          });
        }
      }
      if (this.tracks.size > 0) {
        const track = JSON.parse(readFileSync(GPX_ROUTE_FILE, 'utf8')) as {
          id: string;
          download: Record<string, unknown>;
        };
        const bytes = gpxRouteBytes();
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        (catalog as { tracks?: unknown[] }).tracks = [...this.tracks].map((id) => ({
          ...track,
          id,
          download: {
            ...track.download,
            url: `${trackGpxUrl(id.replace(/^track-/, ''))}?h=${sha256.slice(0, 12)}`,
            size: bytes.length,
            sha256,
            ...(this.terrains.has(id) ? { terrain: terrainEntry(id) } : {}),
          },
        }));
      }
      (catalog as { track_videos?: unknown[] }).track_videos = catalog.routes.filter((route) =>
        this.routeOnly.has(route.id),
      );
      catalog.routes = catalog.routes.filter((route) => !this.routeOnly.has(route.id));
      const body = JSON.stringify(catalog);
      const etag = `"${createHash('sha1').update(body).digest('hex')}"`;
      const asked = Object.entries(request.headers ?? {}).find(
        ([name]) => name.toLowerCase() === 'if-none-match',
      )?.[1];
      if (asked === etag) return { status: 304, headers: { etag }, body: '' };
      this.served.push(etag);
      return {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8', etag },
        body,
      };
    },
  };
}

/** The catalog's `download.terrain` of a track, for the terrain of tests/fixtures/terrain. */
function terrainEntry(id: string) {
  const bytes = terrainBytes();
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return {
    url: `${trackTerrainUrl(id.replace(/^track-/, ''))}?h=${sha256.slice(0, 12)}`,
    format: 'ridrs-route-terrain',
    size: bytes.length,
    sha256,
    zooms: [12, 13, 15],
    attribution: 'Copernicus test · DTM test, CC BY 4.0',
  };
}

const simulations = new WeakMap<RidrsWorld, SimulatedScenic>();

/** The simulated ridrs Scenic of a scenario that runs `video-source-scenic`. */
export function scenic(world: RidrsWorld): SimulatedScenic {
  const simulation = simulations.get(world);
  if (!simulation)
    throw new Error(
      'Expected the simulated ridrs Scenic: the scenario runs no video-source-scenic',
    );
  return simulation;
}

/**
 * Gives `video-source-scenic` the simulated ridrs Scenic as its `net.http`, so that no scenario
 * reaches the network: every scenario that runs the plugin gets it.
 */
export async function simulateScenic(world: RidrsWorld): Promise<void> {
  damaged.clear();
  const simulation = new SimulatedScenic();
  simulations.set(world, simulation);
  world.getBehavior('simulated-scenic').providedImplementations.set('net.http', simulation.http);
  await world.writeProbePluginFolder({
    folder: 'simulated-scenic',
    id: 'simulated-scenic',
    types: ['transport'],
    provides: ['net.http'],
  });
}
