// SPDX-License-Identifier: AGPL-3.0-or-later
import { BAND } from "./worldCoast";
import type { WorldData } from "./world";
import type { Footprint } from "./worldRoadCut";

// Each triangle has three (east, south, value) triples. Value is ground elevation
// on land and distance from shore on water. Separate vertices keep normals distinct.
export type Shore = { cell: number; level: number; land: number[]; water: number[]; walls?: number[] };
export type WaterTile = {
  wet?: [level: number, runs: number[]][];
  shore?: Shore[];
  bank?: number[];
  shallows?: number[];
};
export type Offshore = { x: number; z: number; size: number; level: number; points: number[] };

type Point = [x: number, z: number, y: number];

// Clip the bank against each existing road triangle. Interpolate the bank height
// in plan, then let the road profile control the pavement and shoulder as usual.
export function clipBank(
  land: number[],
  points: number[],
  triangles: Uint32Array,
  emit: (polygon: Point[]) => void,
) {
  for (let j = 0; j < triangles.length; j += 3) {
    for (let k = 0; k < land.length; k += 9) {
      let poly: Point[] = [];
      for (let i = k; i < k + 9; i += 3) poly.push([land[i], land[i + 1], land[i + 2]]);
      // Delaunator returns clockwise triangles in Cartesian coordinates.
      for (let e = 0; e < 3 && poly.length; e++) {
        const a = 2 * triangles[j + e],
          b = 2 * triangles[j + ((e + 1) % 3)];
        const dx = points[b] - points[a],
          dz = points[b + 1] - points[a + 1];
        const side = (p: Point) => (p[0] - points[a]) * dz - (p[1] - points[a + 1]) * dx;
        const next: Point[] = [];
        let prev = poly[poly.length - 1],
          s = side(prev);
        for (const p of poly) {
          const t = side(p);
          if (s * t < 0) {
            const f = s / (s - t);
            next.push([
              prev[0] + f * (p[0] - prev[0]),
              prev[1] + f * (p[1] - prev[1]),
              prev[2] + f * (p[2] - prev[2]),
            ]);
          }
          if (t >= 0) next.push(p);
          prev = p;
          s = t;
        }
        poly = next;
      }
      if (poly.length >= 3) emit(poly);
    }
  }
}

export class WaterMesh {
  readonly patches = new Map<string, Shore>();
  private levels = new Map<string, Float64Array>();
  private positions: number[] = [];
  private distances: number[] = [];
  private indices: number[] = [];
  readonly ranges: { x: number; z: number; offset: number; count: number; radius?: number }[] = [];
  private offshore = new Map<string, Offshore[]>();
  private offshoreSize = 0;
  private readonly span: number;

  constructor(private data: WorldData, coast?: (x: number, z: number) => number) {
    const { cells, step } = data;
    const stride = cells + 1,
      span = (this.span = cells * step);
    const vertex = (x: number, y: number, z: number, d: number) => {
      this.positions.push(x, y, z);
      return this.distances.push(d) - 1;
    };
    for (const tile of data.tiles) {
      if (!tile.wet && !tile.shore) continue;
      const offset = this.indices.length;
      const levels = new Float64Array(cells * cells).fill(NaN);
      this.levels.set(tile.x + "," + tile.z, levels);
      const shallow = tile.shallows ?? [],
        depth = new Float32Array(stride * stride).fill(32);
      for (let i = 0; i < shallow.length; i += 2) depth[shallow[i]] = shallow[i + 1];
      for (const [level, runs] of tile.wet ?? []) {
        const grid = new Int32Array(stride * stride).fill(-1);
        const point = (i: number) => {
          if (grid[i] < 0)
            grid[i] = vertex(tile.x + (i % stride) * step, level, tile.z + Math.floor(i / stride) * step, depth[i]);
          return grid[i];
        };
        for (let i = 0; i < runs.length; i += 2) {
          for (let k = runs[i]; k < runs[i] + runs[i + 1]; k++) {
            levels[k] = level;
            const a = k + Math.floor(k / cells);
            this.indices.push(
              point(a),
              point(a + stride),
              point(a + 1),
              point(a + 1),
              point(a + stride),
              point(a + stride + 1),
            );
          }
        }
      }
      for (const patch of tile.shore ?? []) {
        const { cell, water, level } = patch;
        const x = tile.x + (cell % cells) * step,
          z = tile.z + Math.floor(cell / cells) * step;
        this.patches.set(x + "," + z, patch);
        for (let j = 0; j < water.length; j += 3)
          this.indices.push(vertex(water[j], level, water[j + 1], water[j + 2]));
      }
      this.ranges.push({ x: tile.x + span / 2, z: tile.z + span / 2, offset, count: this.indices.length - offset });
    }
    for (const tile of data.offshore ?? []) {
      const { x, z, size, points, level } = tile;
      this.offshoreSize = size;
      const key = Math.floor(x / size) + "," + Math.floor(z / size);
      if (!this.offshore.has(key)) this.offshore.set(key, []);
      this.offshore.get(key)!.push(tile);
      const offset = this.indices.length;
      // Offshore faces can span half a kilometre. Bisect long sides at
      // the coast so the shallows stay in metres even on a large face.
      const point = (x: number, z: number) => vertex(x, level, z, level === 0 && coast ? coast(x, z) : BAND);
      const side = (a: number, b: number) => {
        return (this.positions[3*a] - this.positions[3*b]) ** 2 + (this.positions[3*a+2] - this.positions[3*b+2]) ** 2;
      };
      const face = (a: number, b: number, c: number) => {
        const ab = side(a, b), bc = side(b, c), ca = side(c, a);
        if (Math.min(this.distances[a], this.distances[b], this.distances[c]) === BAND || Math.max(ab, bc, ca) <= 12 ** 2) {
          this.indices.push(a, b, c);
          return;
        }
        if (bc > ab && bc >= ca) [a, b, c] = [b, c, a];
        else if (ca > ab) [a, b, c] = [c, a, b];
        const m = point((this.positions[3*a] + this.positions[3*b]) / 2,
                        (this.positions[3*a+2] + this.positions[3*b+2]) / 2);
        face(a, m, c);
        face(m, b, c);
      };
      for (let i = 0; i < points.length; i += 6)
        face(point(points[i], points[i+1]), point(points[i+2], points[i+3]), point(points[i+4], points[i+5]));
      this.ranges.push({ x, z, radius: size, offset, count: this.indices.length - offset });
    }
  }

  // Test the deck footprint, not just the cell containing it. A dry
  // abutment can share a coarse cell with a narrow strip of water.
  crosses(cut: Footprint, visit?: (poly: Point[], level: number) => void) {
    const { step } = this.data;
    let quad: number[] | undefined;
    let hit = false;
    // The swept outline is positive in east/south. Clip clockwise triangles.
    const faces = new Uint32Array([0, 2, 1, 0, 3, 2]);
    for (let x = Math.floor(cut.minX / step) * step; x < cut.maxX; x += step) {
      for (let z = Math.floor(cut.minZ / step) * step; z < cut.maxZ; z += step) {
        const patch = this.patches.get(x + "," + z);
        const level = patch?.level ?? this.level(x,z);
        if (level === null) continue;
        quad ??= cut.outline.flatMap(({ x, z }) => [x, z]);
        const area = patch?.water ?? [
          x,
          z,
          0,
          x + step,
          z,
          0,
          x,
          z + step,
          0,
          x + step,
          z,
          0,
          x + step,
          z + step,
          0,
          x,
          z + step,
          0,
        ];
        clipBank(area, quad, faces, (poly) => {
          hit = true;
          visit?.(poly,level);
        });
        if (hit && !visit) return true;
      }
    }
    return hit;
  }

  isWater(x: number, z: number) {
    const { step } = this.data;
    const patch = this.patches.get(Math.floor(x / step) * step + "," + Math.floor(z / step) * step);
    return patch ? this.landHeight(patch, x, z) === null : this.level(x, z) !== null;
  }

  // A span can cross a cut cell. Its valley floor must sample the
  // shoreline triangles rather than the untrimmed source height field.
  bankHeight(x: number, z: number) {
    const { step } = this.data;
    const patch = this.patches.get(Math.floor(x / step) * step + "," + Math.floor(z / step) * step);
    return patch ? this.landHeight(patch, x, z) ?? patch.level : this.level(x, z);
  }

  private landHeight(patch: Shore, x: number, z: number) {
    const p = patch.land;
    for (let i = 0; i < p.length; i += 9) {
      const dx = x - p[i],
        dz = z - p[i + 1];
      const bx = p[i + 3] - p[i],
        bz = p[i + 4] - p[i + 1],
        cx = p[i + 6] - p[i],
        cz = p[i + 7] - p[i + 1];
      const det = bx * cz - bz * cx;
      if (!det) continue;
      const u = (dx * cz - dz * cx) / det,
        v = (dz * bx - dx * bz) / det;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001)
        return (1 - u - v) * p[i + 2] + u * p[i + 5] + v * p[i + 8];
    }
    return null;
  }

  level(x: number, z: number) {
    if (!this.levels.size) return null;
    const { step, cells } = this.data,
      span = this.span;
    const a = Math.floor(x / span) * span,
      b = Math.floor(z / span) * span;
    const levels = this.levels.get(a + "," + b);
    if (!levels) return null;
    const y = levels[Math.floor((z - b) / step) * cells + Math.floor((x - a) / step)];
    return Number.isFinite(y) ? y : null;
  }

  // Free flight can leave the source grid. Only constrain the camera over
  // actual water triangles, including the holes around offshore islands.
  distantLevel(x: number, z: number) {
    const size = this.offshoreSize;
    if (!size) return null;
    const key = Math.floor(x / size) + "," + Math.floor(z / size);
    for (const { points: p, level } of this.offshore.get(key) ?? []) {
      for (let i = 0; i < p.length; i += 6) {
        const a = p[i],
          b = p[i + 1],
          dx = p[i + 2] - a,
          dz = p[i + 3] - b;
        const ex = p[i + 4] - a,
          ez = p[i + 5] - b,
          det = dx * ez - dz * ex;
        if (!det) continue;
        const u = ((x - a) * ez - (z - b) * ex) / det,
          v = ((z - b) * dx - (x - a) * dz) / det;
        if (u >= 0 && v >= 0 && u + v <= 1) return level;
      }
    }
    return null;
  }

  get vertexCount() {
    return this.distances.length;
  }
  get indexCount() {
    return this.indices.length;
  }

  pack(base: number, first: number, v: Float32Array, f: Uint32Array, water: Float32Array) {
    v.set(this.positions, 3 * base);
    water.set(this.distances, base);
    for (let i = 0; i < this.indices.length; i++) f[first + i] = base + this.indices[i];
    for (const range of this.ranges) range.offset += first;
    const count = this.indices.length;
    this.indices = [];
    this.positions = [];
    this.distances = [];
    return count;
  }
}
