// SPDX-License-Identifier: AGPL-3.0-or-later

import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles, type Source } from 'pmtiles';
import { latitudeOf, longitudeOf, type Terrain, tileSize, tileXY } from './terrain.ts';
import type { Place } from './terrain-lod.ts';

/**
 * The world along a route (ADR 0168, docs/formats/ridrs-route-world-v1.md): buildings and single
 * trees in a corridor around it, as vector tiles (MVT) in one PMTiles file, written by video2gpx
 * `route-world`. Each feature lies whole in the tile of its centre, so a feature is read once.
 * Only drawn: the ride keeps its GPX (rule 10).
 */

/** The world file beside a route's GPX and terrain. */
export const WORLD_FILE = 'world.pmtiles';

export type WorldLayer = 'buildings' | 'trees';

/** The metadata of a world file. */
export interface WorldMeta {
  readonly format: 'ridrs-route-world';
  readonly version: number;
  readonly layers: readonly {
    readonly name: WorldLayer;
    readonly zoom: number;
    readonly corridor_m: number;
  }[];
  /** The licence the file is offered under: ODbL, as a database derived from OpenStreetMap. */
  readonly licence: string;
  readonly sources: readonly {
    readonly name: string;
    readonly attribution: string;
    readonly licence: string;
  }[];
}

/** How a building's roof is shaped. */
export type Roof = 'gable' | 'hip' | 'flat';

export interface Building {
  readonly id: number;
  /** The outline of its walls, counter-clockwise seen from above, not closed. */
  readonly footprint: readonly Place[];
  /** m from its ground to the top of its roof. */
  readonly height: number;
  readonly roof: Roof;
}

export interface Tree {
  readonly id: number;
  readonly latitude: number;
  readonly longitude: number;
  /** m from its foot to its top. */
  readonly height: number;
  /** m of its crown's radius. */
  readonly crown: number;
}

/** What the world has in a part of it. */
export interface WorldPart {
  readonly buildings: readonly Building[];
  readonly trees: readonly Tree[];
}

const ROOFS: readonly Roof[] = ['gable', 'hip', 'flat'];

/** A route's world file, its tiles read as asked for. */
export class World {
  private readonly tiles = new Map<string, Promise<VectorTile | null>>();

  private constructor(
    private readonly file: PMTiles,
    readonly meta: WorldMeta,
  ) {}

  /** Opens a world file by its URL (read by byte ranges) or a PMTiles source. */
  static async open(source: string | Source): Promise<World> {
    const file = new PMTiles(source);
    const meta = (await file.getMetadata()) as Partial<WorldMeta> | undefined;
    if (meta?.format !== 'ridrs-route-world' || meta.version !== 1 || !meta.layers?.length) {
      throw new Error(`Not a ridrs route world of version 1 (${meta?.format} ${meta?.version})`);
    }
    return new World(file, {
      format: meta.format,
      version: meta.version,
      layers: meta.layers,
      licence: meta.licence ?? '',
      sources: meta.sources ?? [],
    });
  }

  /** The credits to show with the world: each source's attribution, once. */
  get credits(): string[] {
    return [...new Set(this.meta.sources.map((source) => source.attribution))];
  }

  /** The buildings and trees whose centre lies within `radius` m of `place`. */
  async around(place: Place, radius: number): Promise<WorldPart> {
    const buildings = new Map<number, Building>();
    const trees = new Map<number, Tree>();
    for (const layer of this.meta.layers) {
      for (const [x, y] of tilesWithin(place, radius, layer.zoom)) {
        const tile = await this.tile(layer.zoom, x, y);
        const features = tile?.layers[layer.name];
        if (!features) continue;
        const at = (px: number, py: number): Place => ({
          latitude: latitudeOf(y + py / features.extent, layer.zoom),
          longitude: longitudeOf(x + px / features.extent, layer.zoom),
        });
        for (let i = 0; i < features.length; i += 1) {
          const feature = features.feature(i);
          const id = Number(feature.id);
          const p = feature.properties;
          if (layer.name === 'buildings') {
            const ring = (feature.loadGeometry()[0] ?? []).map((q) => at(q.x, q.y));
            if (ring.length > 1) ring.pop(); // MVT closes its rings
            const building: Building = {
              id,
              footprint: ring.reverse(), // MVT's y runs south: its clockwise is counter-clockwise
              height: Number(p.height),
              roof: ROOFS.includes(p.roof as Roof) ? (p.roof as Roof) : 'gable',
            };
            if (distance(place, centreOf(building.footprint)) <= radius)
              buildings.set(id, building);
          } else {
            const q = feature.loadGeometry()[0]?.[0];
            if (!q) continue;
            const tree: Tree = {
              id,
              ...at(q.x, q.y),
              height: Number(p.height),
              crown: Number(p.crown),
            };
            if (distance(place, tree) <= radius) trees.set(id, tree);
          }
        }
      }
    }
    return { buildings: [...buildings.values()], trees: [...trees.values()] };
  }

  private tile(z: number, x: number, y: number): Promise<VectorTile | null> {
    const key = `${z}/${x}/${y}`;
    let found = this.tiles.get(key);
    if (!found) {
      found = this.file
        .getZxy(z, x, y)
        .then((got) => (got ? new VectorTile(new PbfReader(new Uint8Array(got.data))) : null));
      this.tiles.set(key, found);
    }
    return found;
  }
}

/** The tiles of zoom `z` that a square of `radius` m around `place` touches. */
function tilesWithin(place: Place, radius: number, z: number): [number, number][] {
  const span = radius / tileSize(z, place.latitude);
  const [fx, fy] = tileXY(place.latitude, place.longitude, z);
  const tiles: [number, number][] = [];
  for (let x = Math.floor(fx - span); x <= Math.floor(fx + span); x += 1) {
    for (let y = Math.floor(fy - span); y <= Math.floor(fy + span); y += 1) tiles.push([x, y]);
  }
  return tiles;
}

const PER_DEGREE = 111_195;

/** m between two places (equirectangular: the world's distances are short). */
function distance(a: Place, b: Place): number {
  const k = Math.cos((a.latitude * Math.PI) / 180);
  return Math.hypot((b.longitude - a.longitude) * k, b.latitude - a.latitude) * PER_DEGREE;
}

/** The mean of a footprint's corners. */
export function centreOf(footprint: readonly Place[]): Place {
  let latitude = 0;
  let longitude = 0;
  for (const corner of footprint) {
    latitude += corner.latitude;
    longitude += corner.longitude;
  }
  return { latitude: latitude / footprint.length, longitude: longitude / footprint.length };
}

/**
 * Where a building's walls stand: the lowest ground under them, at its corners and every 2 m
 * along its walls, so it never floats on a slope. Undefined where the terrain is not loaded.
 */
export function groundOf(terrain: Terrain, building: Building): number | undefined {
  let lowest = Number.POSITIVE_INFINITY;
  const n = building.footprint.length;
  for (let i = 0; i < n; i += 1) {
    const a = building.footprint[i] as Place;
    const b = building.footprint[(i + 1) % n] as Place;
    const steps = Math.max(1, Math.ceil(distance(a, b) / 2));
    for (let k = 0; k < steps; k += 1) {
      const t = k / steps;
      const h = terrain.heightAt(
        a.latitude + (b.latitude - a.latitude) * t,
        a.longitude + (b.longitude - a.longitude) * t,
      );
      if (h === undefined) return undefined;
      lowest = Math.min(lowest, h);
    }
  }
  return lowest;
}
