// SPDX-License-Identifier: AGPL-3.0-or-later
// The 3D landscape of a route (ADR 0231): the terrain corridor lifted onto the road, the road and the
// water, as the pipeline step `world-landscape` writes them, meshed for the Godot preview (ADR 0232).
import { BAND, coastDistances, shapeCoast } from "./worldCoast";
import { WaterMesh, type Offshore, type WaterTile } from "./worldWater";
import { RoadMesh, centreLine, STREET_BANK, type RoadSample } from "./worldRoad";
import { atDistance } from "./worldComparison";
import type { EdgeLine } from "./worldEdges";
import { sceneryMeshes, type Scenery, type Layer } from "./worldScenery";
import { horizonMeshes, type HorizonRing } from "./worldHorizon";

/** A mesh drawn as is, without the terrain's packed arrays. */
export interface ObjectMesh {
  positions: Float32Array;
  slopes: Float32Array;
  surface: Float32Array;
  indices: Uint32Array;
}

/** The frame of one horizon raster in `world/horizon.npz`. */
export interface HorizonRaster { x0: number; z0: number; step: number; shape: [number, number]; coverage: number }

// Metres east, up and south. Adjacent tiles share their last row/column.
export interface WorldData {
  scenery?: Scenery;
  step: number;
  cells: number;
  // Same order as heights. A "1" marks a sample filled from a coarser model. Heights are lifted onto the road.
  tiles: (WaterTile & { x: number; z: number; heights: (number | null)[]; fallback?: string })[];
  offshore?: Offshore[];
  uncertainLakes?: number;
  waterUnavailable?: boolean;
  route: [distance: number, x: number, z: number][];
  road?: RoadSample[];
  // Independent OSM strips on laser terraces. Only the main road has a ride clock.
  streets?: [x: number, height: number, z: number, halfWidth: number][][];
  // Left and right laser relief relative to each street station on coarse grids.
  streetBanks?: [left: number | null, right: number | null][][];
  // Terrain edges; the landscape step has none, the road mesh accepts them.
  edges?: EdgeLine[];
  // The gap between the road profile and the terrain that the tiles were lifted by.
  lift?: { sigma: number; full: number; fade: number; shore: number; gapMedian: number; gapRange: [number, number]; liftedMax: number };
  // The video clock on the route (time, distance, shot, road height, grade); null without matched video time.
  video?: import("./worldComparison").Comparison | null;
  // Corridor cells without laser aligned to the laser (count, median and largest change in metres).
  blend?: { cells: number; medianM: number; maxM: number };
  horizon?: { file: string; near: HorizonRaster; far: HorizonRaster; sources: string[]; rings?: HorizonRing[] } | null;
  sources: string[];
}

/** The landscape as the preview draws it; refuses a road that does not match the route. */
export function landscape(data: WorldData): WorldData {
  if (!data.road || data.road.length !== data.route.length) throw new Error("Die Straßenform fehlt oder passt nicht zur Route.");
  return data;
}

export class Terrain {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
  readonly slopes: Float32Array;
  readonly edges: Float32Array;
  readonly water: Float32Array;
  private waterMesh: WaterMesh;
  private rendered = new Map<string, (number | null)[]>();
  private road: RoadMesh;
  readonly skippedHouses: number[] = [];
  sceneryStage = 4;
  readonly ranges: { layer?: Layer; x: number; z: number; radius?: number; objects?: ObjectMesh; offset: number; count: number }[] = [];
  readonly length: number;
  readonly start: number;
  readonly coverage: number;
  readonly lidarCoverage: number;
  private tiles = new Map<string, WorldData["tiles"][number]>();
  private track: number[] = [];

  constructor(readonly data: WorldData, readonly showStreets = true) {
    const { tiles, step, cells, route } = data;
    const stride = cells + 1, size = stride ** 2;

    let count = 0;
    const span = step * cells;
    for (const tile of tiles) {
      const key = tile.x + "," + tile.z;
      this.tiles.set(key, tile);
      if (tile.bank) {
        const h = tile.heights.slice();
        for (let i = 0; i < tile.bank.length; i += 2) h[tile.bank[i]] = tile.bank[i+1];
        this.rendered.set(key, h);
      }
    }
    const { fields: coast, horizon, offshoreDistance } = coastDistances(data);
    const water = this.waterMesh = new WaterMesh(data, offshoreDistance);
    shapeCoast(data, water, coast, this.rendered, (x, z) => this.lidar(x, z));
    const surface = (x: number, z: number) => this.ground(x, z, false, true);
    const road = this.road = new RoadMesh(showStreets ? data : { ...data, streets: undefined }, water, surface);
    const base = tiles.length * size;
    const waterBase = base + road.positions.length/3;
    this.vertices = new Float32Array(3 * (waterBase + water.vertexCount));
    this.water = new Float32Array(this.vertices.length/3).fill(-1);
    this.edges = new Float32Array(this.vertices.length / 3);
    this.edges.fill(100, 0, base);
    this.slopes = new Float32Array(this.edges.length * 2);
    const indices = new Uint32Array(tiles.length * cells ** 2 * 6 + road.indices.length + water.indexCount);
    for (const [k, tile] of tiles.entries()) {
      const offset = count;
      // Central differences for smooth lighting, continuing across shared tile boundaries.
      const adjacent = (x: number, z: number) => this.rendered.get(x + "," + z) ?? this.tiles.get(x + "," + z)?.heights;
      const west = adjacent(tile.x - span, tile.z), east = adjacent(tile.x + span, tile.z);
      const north = adjacent(tile.x, tile.z - span), south = adjacent(tile.x, tile.z + span);
      const h = adjacent(tile.x, tile.z)!;
      const distance = coast.get(tile);
      for (let i = 0; i < size; i++) {
        const a = k * size + i, y = h[i];
        // Ground has no road edge. Encode proximity to the sea above its sentinel.
        if (distance) this.edges[a] = 100 + (BAND - distance[i]);
        this.vertices[3 * a] = tile.x + i % stride * step;
        this.vertices[3 * a + 1] = y ?? 0;
        this.vertices[3 * a + 2] = tile.z + Math.floor(i / stride) * step;
        const col = i % stride;
        const left = col ? h[i - 1] : west?.[i + cells - 1];
        const right = col < cells ? h[i + 1] : east?.[i - cells + 1];
        const up = i >= stride ? h[i - stride] : north?.[i + (cells - 1) * stride];
        const down = i < cells * stride ? h[i + stride] : south?.[stride + col];
        if (y == null) continue;
        this.slopes[2 * a] = ((left ?? y) - (right ?? y)) / (2 * step);
        this.slopes[2 * a + 1] = ((up ?? y) - (down ?? y)) / (2 * step);
        if (col === cells || i >= cells * stride) continue;
        if (h[i + 1] == null || h[i + stride] == null || h[i + stride + 1] == null) continue;
        if (water.level(this.vertices[3*a], this.vertices[3*a+2]) !== null) continue;
        if (road.cells.has(this.vertices[3 * a] + "," + this.vertices[3 * a + 2])) continue;
        indices[count++] = a; indices[count++] = a + stride; indices[count++] = a + 1;
        indices[count++] = a + 1; indices[count++] = a + stride; indices[count++] = a + stride + 1;
      }
      if (count > offset) this.ranges.push({ x: tile.x + span / 2, z: tile.z + span / 2, offset, count: count - offset });
    }
    const roadStart = count;
    count += road.indices.length;
    road.pack(base, roadStart, this.vertices, indices, this.edges, this.water);
    for (const range of road.ranges) this.ranges.push(range);
    this.smoothPavement(indices, roadStart, count, base);
    // Match the source grid's lighting where the cut or fill meets unmodified ground.
    for (let a = base; a < waterBase; a++) {
      if (this.edges[a] <= 0.6) continue;
      const x = this.vertices[3 * a], z = this.vertices[3 * a + 2], y = surface(x, z);
      if (y === null) continue;
      if (this.edges[a] === 100) {
        const tx = Math.floor(x / span) * span, tz = Math.floor(z / span) * span;
        const tile = this.tiles.get(tx + "," + tz);
        const field = tile && coast.get(tile);
        if (field) {
          const d = this.sample(field, (x - tx) / step, (z - tz) / step);
          this.edges[a] += BAND - (d ?? BAND);
        }
      }
      this.slopes[2 * a] = ((surface(x - step, z) ?? y) - (surface(x + step, z) ?? y)) / (2 * step);
      this.slopes[2 * a + 1] = ((surface(x, z - step) ?? y) - (surface(x, z + step) ?? y)) / (2 * step);
    }
    this.shapeLighting(road.shaped, indices, roadStart, roadStart + road.indices.length);
    count += water.pack(waterBase, count, this.vertices, indices, this.water);
    for (const range of water.ranges) this.ranges.push(range);
    this.indices = indices.subarray(0, count);
    this.length = route[route.length - 1][0];
    // Coverage refers to the source terrain, even when the profile spans a gap.
    let last = -1, covered = 0, laser = 0, first = -1;
    route.forEach(([s, x, z], i) => {
      const y = this.ground(x, z);
      if (y === null) return;
      if (first < 0) first = s;
      covered++;
      if (this.lidar(x, z) !== null) laser++;
      for (let j = last + 1; j < i; j++) {
        this.track[j] = last < 0 ? y : this.track[last] + (y - this.track[last]) * (route[j][0] - route[last][0]) / (s - route[last][0]);
      }
      this.track[i] = y;
      last = i;
    });
    if (last < 0 || !count) throw new Error("Für diese Route liegen keine nutzbaren Geländehöhen vor.");
    for (let j = last + 1; j < route.length; j++) this.track[j] = this.track[last];
    if (data.road) this.track = data.road.map(([y]) => y);
    this.start = first;
    this.coverage = covered / route.length;
    this.lidarCoverage = laser / route.length;
    // The mapped road axis, drawn above the provisional pavement.
    if (data.road?.length) {
      const line = centreLine(data);
      if (line.indices.length) {
        const r = route[Math.floor(route.length / 2)];
        this.ranges.push({ x: r[1], z: r[2], radius: 1e7, objects: line, offset: 0, count: line.indices.length });
      }
    }
    // The terrain out to the horizon, always drawn: Godot selects every range within its radius.
    const corridor = (x: number, z: number) => water.bankHeight(x, z) ?? surface(x, z);
    let ringHeight: (x: number, z: number) => number | null = () => null;
    for (const { x, z, mesh } of horizonMeshes(data.horizon?.rings ?? [], corridor, horizon, (x, z) => water.distantLevel(x, z), sample => { ringHeight = sample; })) {
      this.ranges.push({ x, z, radius: 1e7, objects: mesh, offset: 0, count: mesh.indices.length });
    }
    if (data.scenery) {
      const ground = (x: number, z: number) => {
        if (water.level(x,z) !== null || water.distantLevel(x,z) !== null || this.pavementHeight(x,z) !== null) return null;
        return this.height(x,z,"terrain") ?? ringHeight(x,z);
      };
      for (const { x, z, layer, mesh } of sceneryMeshes(data.scenery, ground, this.skippedHouses)) {
        this.ranges.push({ x, z, layer, objects: mesh, offset: 0, count: mesh.indices.length });
      }
    }
  }

  // Terrain edges move vertices away from the raster. Their lighting follows
  // the mesh around them: area-weighted, so the narrow wall face, which has
  // vertices of its own, cannot tilt the terrace above it.
  private shapeLighting(shaped: number[], indices: Uint32Array, start: number, end: number) {
    if (!shaped.length) return;
    const v = this.vertices, mark = new Set(shaped);
    const sum = new Map<number, [number, number, number]>();
    for (let i = start; i < end; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      if (!mark.has(a) && !mark.has(b) && !mark.has(c)) continue;
      const dx = v[3 * b] - v[3 * a], dy = v[3 * b + 1] - v[3 * a + 1], dz = v[3 * b + 2] - v[3 * a + 2];
      const ex = v[3 * c] - v[3 * a], ey = v[3 * c + 1] - v[3 * a + 1], ez = v[3 * c + 2] - v[3 * a + 2];
      const ny = dz * ex - dx * ez, sign = Math.sign(ny);
      if (!ny) continue;
      for (const k of [a, b, c]) {
        if (!mark.has(k)) continue;
        const s = sum.get(k) ?? [0, 0, 0];
        s[0] += sign * (dy * ez - dz * ey);
        s[1] += sign * (dx * ey - dy * ex);
        s[2] += Math.abs(ny);
        sum.set(k, s);
      }
    }
    for (const [k, [x, z, area]] of sum) {
      this.slopes[2 * k] = x / area;
      this.slopes[2 * k + 1] = z / area;
    }
  }

  // Area-weighted slope suppresses sliver highlights where the inside lane narrows.
  // Exclude the banks so the cliff cannot tilt the lighting of the asphalt.
  private smoothPavement(indices: Uint32Array, start: number, count: number, base: number) {
    const v = this.vertices, area = new Float32Array(this.edges.length - base);
    for (let i = start; i < count; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      if (Math.max(this.edges[a], this.edges[b], this.edges[c]) > 0.6) continue;
      // A sliver along a clipped shoulder can have three points on the
      // same rail. Its nearly zero projected area is no pavement normal.
      if (this.water[a] === STREET_BANK || this.water[b] === STREET_BANK || this.water[c] === STREET_BANK) continue;
      const dx = v[3 * b] - v[3 * a], dy = v[3 * b + 1] - v[3 * a + 1], dz = v[3 * b + 2] - v[3 * a + 2];
      const ex = v[3 * c] - v[3 * a], ey = v[3 * c + 1] - v[3 * a + 1], ez = v[3 * c + 2] - v[3 * a + 2];
      const ny = dz * ex - dx * ez, sign = Math.sign(ny);
      for (let j = i; j < i + 3; j++) {
        const k = indices[j];
        this.slopes[2 * k] += sign * (dy * ez - dz * ey);
        this.slopes[2 * k + 1] += sign * (dx * ey - dy * ex);
        area[k - base] += Math.abs(ny);
      }
    }
    for (let i = 0; i < area.length; i++) {
      if (!area[i]) continue;
      this.slopes[2 * (base + i)] /= area[i];
      this.slopes[2 * (base + i) + 1] /= area[i];
    }
  }

  // The flying camera follows the top surface. The two independent queries
  // also let the route audit measure a buried road or the ground below a deck.
  height(x: number, z: number, layer: "visible" | "terrain" | "pavement" = "visible"): number | null {
    const { step } = this.data;
    const key = Math.floor(x / step) * step + "," + Math.floor(z / step) * step;
    const hit = this.road.height(key, x, z, this.vertices, this.indices, layer);
    if (hit !== null) return hit;
    if (layer === "pavement") {
      // A terminal GPX point can round just outside its end face. Retry
      // at the exact coordinates that were packed into the vertex buffer.
      const u = Math.fround(x), v = Math.fround(z);
      const packed = Math.floor(u / step) * step + "," + Math.floor(v / step) * step;
      return this.road.height(packed, u, v, this.vertices, this.indices, layer);
    }
    return this.waterMesh.level(x, z) ?? this.waterMesh.patches.get(key)?.level ??
      (this.road.cells.has(key) ? null : this.ground(x, z, false, true)) ?? this.waterMesh.distantLevel(x, z);
  }

  pavementHeight(x: number, z: number) {
    return this.height(x, z, "pavement");
  }

  lidar(x: number, z: number): number | null {
    return this.ground(x, z, true);
  }

  ground(x: number, z: number, laserOnly = false, rendered = false): number | null {
    const { cells, step } = this.data;
    const span = cells * step;
    const tx = Math.floor(x / span) * span, tz = Math.floor(z / span) * span;
    // At a tile edge the last cell of the adjoining tile may be the only one available.
    for (const ox of x === tx ? [tx, tx - span] : [tx]) {
      for (const oz of z === tz ? [tz, tz - span] : [tz]) {
        const tile = this.tiles.get(ox + "," + oz);
        if (!tile) continue;
        const y = this.sample((rendered && this.rendered.get(ox + "," + oz)) || tile.heights, (x - ox) / step, (z - oz) / step, laserOnly ? tile.fallback : undefined);
        if (y !== null) return y;
      }
    }
    return null;
  }

  private sample(h: (number | null)[] | Float32Array, u: number, v: number, exclude?: string) {
    const { cells } = this.data;
    const col = Math.min(cells - 1, Math.floor(u)), row = Math.min(cells - 1, Math.floor(v));
    const i = row * (cells + 1) + col;
    const at = (k: number) => exclude?.[k] === "1" ? null : h[k];
    const a = at(i), b = at(i + 1), c = at(i + cells + 1), d = at(i + cells + 2);
    const dx = u - col, dz = v - row;
    // A valid adjacent cell still owns the common edge next to a data void.
    if (a == null || b == null || c == null || d == null) {
      if (!dx && !dz) return a;
      if (!dx && a != null && c != null) return a + dz * (c - a);
      if (!dz && a != null && b != null) return a + dx * (b - a);
      if (dx === 1 && b != null && d != null) return b + dz * (d - b);
      if (dz === 1 && c != null && d != null) return c + dx * (d - c);
      return null;
    }
    return dx + dz <= 1 ? a + dx * (b - a) + dz * (c - a) : d + (1 - dx) * (c - d) + (1 - dz) * (b - d);
  }

  point(s: number) {
    const r = this.data.route;
    let lo = 0, hi = r.length - 1;
    while (hi > lo + 1) {
      const mid = (lo + hi) >> 1;
      if (r[mid][0] <= s) lo = mid; else hi = mid;
    }
    const t = (s - r[lo][0]) / (r[hi][0] - r[lo][0]);
    const mix = (a: number, b: number) => a + t * (b - a);
    return { x: mix(r[lo][1], r[hi][1]), z: mix(r[lo][2], r[hi][2]), y: mix(this.track[lo], this.track[hi]) };
  }
}

export class WorldCamera {
  distance = 0;
  pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };

  constructor(public terrain: Terrain) { this.seek(terrain.start); }

  // Keep the eye position and direction when comparing two versions of the same route.
  setTerrain(terrain: Terrain) {
    this.terrain = terrain;
  }

  seek(s: number) {
    const t = this.terrain;
    this.distance = Math.max(0, Math.min(t.length, s));
    const point = (s: number) => {
      const road = t.point(s);
      const line = t.data.video && atDistance(t.data.video, s);
      return line ? { ...road, ...line } : road;
    };
    const here = point(this.distance);
    const from = point(Math.max(0, this.distance - 6)), to = point(Math.min(t.length, this.distance + 18));
    // Anticipate sharp ridges in the bare ground, particularly above tunnels.
    let y = Math.max(here.y, t.height(here.x, here.z) ?? here.y);
    for (let d = -30; d <= 30; d += 5) {
      const sample = point(Math.max(0, Math.min(t.length, this.distance + d)));
      y = Math.max(y, (t.height(sample.x, sample.z) ?? sample.y) - d * d / 50);
    }
    this.pose = { x: here.x, y: y + 14, z: here.z, yaw: Math.atan2(to.x - from.x, from.z - to.z), pitch: -0.36 };
  }

  fly(forward: number, right: number, up: number) {
    const p = this.pose, sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
    p.x += sin * Math.cos(p.pitch) * forward + cos * right;
    p.z += -cos * Math.cos(p.pitch) * forward + sin * right;
    p.y += up + Math.sin(p.pitch) * forward;
    const ground = this.terrain.height(p.x, p.z);
    if (ground !== null) p.y = Math.max(ground + 1.7, p.y);
  }
}
