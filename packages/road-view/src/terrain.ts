// SPDX-License-Identifier: AGPL-3.0-or-later

import { EARTH_RADIUS } from '@ridrs/ride';
import { decode } from 'fast-png';
import { PMTiles, type RangeResponse, type Source } from 'pmtiles';
import type { Structures } from './geometry.ts';

/**
 * The terrain around a route (ADR 0163, docs/formats/ridrs-route-terrain-v1.md): Terrain-RGB
 * tiles of Web Mercator in one PMTiles file, written by video2gpx `route-terrain`, the road
 * burned in along the road view's line. The file is read by byte ranges, a tile when it is
 * needed; a height is taken from the finest tile loaded that covers the place.
 */

/** Pixels along a tile's side. */
export const TILE = 256;

/** The metadata of a terrain file. */
export interface TerrainMeta {
  readonly format: 'ridrs-route-terrain';
  readonly version: number;
  readonly encoding: 'terrain-rgb';
  readonly zooms: readonly { readonly zoom: number; readonly corridor_m: number }[];
  readonly tunnels: readonly (readonly [number, number])[];
  readonly bridges: readonly (readonly [number, number])[];
  readonly sources: readonly {
    readonly name: string;
    readonly tiles: number;
    readonly attribution: string;
    readonly licence: string;
  }[];
}

/** Web Mercator tile coordinates of a place at zoom `z`, as fractions: the tile is their floor. */
export function tileXY(latitude: number, longitude: number, z: number): [number, number] {
  const n = 2 ** z;
  const phi = (latitude * Math.PI) / 180;
  return [
    ((longitude + 180) / 360) * n,
    ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n,
  ];
}

/** The latitude of the tile row edge `y` (fractional) at zoom `z`. */
export function latitudeOf(y: number, z: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
}

/** The longitude of the tile column edge `x` (fractional) at zoom `z`. */
export function longitudeOf(x: number, z: number): number {
  return (x / 2 ** z) * 360 - 180;
}

/** m along a tile's side at zoom `z` at `latitude`. */
export function tileSize(z: number, latitude: number): number {
  return (2 * Math.PI * EARTH_RADIUS * Math.cos((latitude * Math.PI) / 180)) / 2 ** z;
}

/** A PMTiles source over bytes in memory (tests, a file read whole). */
export function bytesSource(bytes: Uint8Array, key: string): Source {
  return {
    getKey: () => key,
    async getBytes(offset: number, length: number): Promise<RangeResponse> {
      const part = bytes.slice(offset, offset + length);
      return { data: part.buffer };
    },
  };
}

/** Heights of a Terrain-RGB PNG, `TILE` × `TILE`, rows from the north. */
export function decodeTerrainRgb(png: Uint8Array): Float32Array {
  const image = decode(png);
  if (image.width !== TILE || image.height !== TILE || image.depth !== 8) {
    throw new Error(`A terrain tile is ${image.width} × ${image.height} px of ${image.depth} bit`);
  }
  const heights = new Float32Array(TILE * TILE);
  const data = image.data;
  const channels = image.channels;
  for (let i = 0; i < heights.length; i += 1) {
    const at = i * channels;
    heights[i] =
      -10000 +
      ((data[at] as number) * 65536 + (data[at + 1] as number) * 256 + (data[at + 2] as number)) *
        0.1;
  }
  return heights;
}

const key = (z: number, x: number, y: number) => `${z}/${x}/${y}`;

/** A route's terrain file, its tiles loaded as asked for. */
export class Terrain {
  /** The zooms the file has tiles of, finest first. */
  readonly zooms: readonly number[];
  /** The heights of tiles loaded; null for a tile the file does not have. */
  private readonly tiles = new Map<string, Float32Array | null>();
  private readonly pending = new Map<string, Promise<Float32Array | null>>();
  /** Counts the tiles loaded, so a view knows when to build again. */
  version = 0;

  private constructor(
    private readonly file: PMTiles,
    readonly meta: TerrainMeta,
  ) {
    this.zooms = [...meta.zooms.map((zoom) => zoom.zoom)].sort((a, b) => b - a);
  }

  /** Opens a terrain file by its URL (read by byte ranges) or a PMTiles source. */
  static async open(source: string | Source): Promise<Terrain> {
    const file = new PMTiles(source);
    const meta = (await file.getMetadata()) as Partial<TerrainMeta> | undefined;
    if (meta?.format !== 'ridrs-route-terrain' || meta.version !== 1 || !meta.zooms?.length) {
      throw new Error(`Not a ridrs route terrain of version 1 (${meta?.format} ${meta?.version})`);
    }
    return new Terrain(file, {
      format: meta.format,
      version: meta.version,
      encoding: 'terrain-rgb',
      zooms: meta.zooms,
      tunnels: meta.tunnels ?? [],
      bridges: meta.bridges ?? [],
      sources: meta.sources ?? [],
    });
  }

  /** The route's tunnels and bridges, in m of the route (the file has them in km). */
  get structures(): Structures {
    const metres = (stretches: TerrainMeta['tunnels']) =>
      stretches.map(([from, to]) => [from * 1000, to * 1000] as const);
    return { tunnels: metres(this.meta.tunnels), bridges: metres(this.meta.bridges) };
  }

  /** The credits to show with the terrain: each source's attribution, once. */
  get credits(): string[] {
    return [...new Set(this.meta.sources.map((source) => source.attribution))];
  }

  /** The heights of a tile: undefined while not loaded, null where the file has none. */
  loaded(z: number, x: number, y: number): Float32Array | null | undefined {
    return this.tiles.get(key(z, x, y));
  }

  /** Loads a tile once; null where the file has none or it cannot be read. */
  load(z: number, x: number, y: number): Promise<Float32Array | null> {
    const k = key(z, x, y);
    const done = this.tiles.get(k);
    if (done !== undefined) return Promise.resolve(done);
    const running = this.pending.get(k);
    if (running) return running;
    const loading = this.file
      .getZxy(z, x, y)
      .then((tile) => (tile ? decodeTerrainRgb(new Uint8Array(tile.data)) : null))
      .catch(() => null)
      .then((heights) => {
        this.tiles.set(k, heights);
        this.pending.delete(k);
        this.version += 1;
        return heights;
      });
    this.pending.set(k, loading);
    return loading;
  }

  /** The height of a pixel by its column and row over the whole zoom; undefined if not loaded. */
  private pixel(z: number, px: number, py: number): number | undefined {
    const heights = this.tiles.get(key(z, Math.floor(px / TILE), Math.floor(py / TILE)));
    if (!heights) return undefined;
    return heights[
      (py - Math.floor(py / TILE) * TILE) * TILE + (px - Math.floor(px / TILE) * TILE)
    ];
  }

  /**
   * The height at a place from the finest loaded tile covering it, bilinear between pixel
   * centres; across a tile's edge into a tile not loaded the edge's pixel stands in. Undefined
   * where no tile is loaded.
   */
  heightAt(
    latitude: number,
    longitude: number,
    finest = Number.POSITIVE_INFINITY,
  ): number | undefined {
    for (const z of this.zooms) {
      if (z > finest) continue;
      const [fx, fy] = tileXY(latitude, longitude, z);
      if (!this.tiles.get(key(z, Math.floor(fx), Math.floor(fy)))) continue;
      const gx = fx * TILE - 0.5;
      const gy = fy * TILE - 0.5;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const tx = gx - x0;
      const ty = gy - y0;
      const left = Math.floor(fx) * TILE;
      const north = Math.floor(fy) * TILE;
      const at = (px: number, py: number): number => {
        const found = this.pixel(z, px, py);
        if (found !== undefined) return found;
        // Not loaded: the nearest pixel of the tile the place lies in, which is.
        const cx = Math.min(Math.max(px, left), left + TILE - 1);
        const cy = Math.min(Math.max(py, north), north + TILE - 1);
        return this.pixel(z, cx, cy) as number;
      };
      const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
      const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
      return top * (1 - ty) + bottom * ty;
    }
    return undefined;
  }
}
