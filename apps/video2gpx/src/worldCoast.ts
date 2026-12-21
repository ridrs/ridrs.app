// SPDX-License-Identifier: AGPL-3.0-or-later
import type { WorldData } from "./world";
import type { WaterMesh } from "./worldWater";

export const BAND = 32; // metres, same as the offshore distance ramp
type Tile = WorldData["tiles"][number];

// Distance to the mapped waterline, including the dry side. The two sides of
// a tile seam must see the same segments, even when only one tile is cut.
export function coastDistances(data: WorldData) {
  const { step, cells } = data;
  const span = step * cells, stride = cells + 1;
  const tiles = new Map(data.tiles.map(t => [t.x + "," + t.z, t]));
  const fields = new Map<Tile, Float32Array>();
  const ring = data.horizon?.rings?.[0];
  const horizon = ring && new Float32Array(ring.rows * ring.cols).fill(BAND);
  // Index the same segments for water triangles beyond the regular grid.
  type Distance = (x: number, z: number) => number;
  const buckets = new Map<string, Distance[]>();
  function offshoreDistance(x: number, z: number) {
    const nearby = buckets.get(Math.floor(x / BAND) + "," + Math.floor(z / BAND));
    let best = BAND ** 2;
    if (nearby) for (const distance2 of nearby) best = Math.min(best, distance2(x, z));
    return Math.sqrt(best);
  }
  function segment(x: number, z: number, u: number, v: number) {
    const dx = u - x, dz = v - z, length2 = dx * dx + dz * dz || 1;
    const left = Math.min(x, u) - BAND, right = Math.max(x, u) + BAND;
    const top = Math.min(z, v) - BAND, bottom = Math.max(z, v) + BAND;
    const distance2 = (a: number, b: number) => {
      const ex = a - x, ez = b - z;
      const t = Math.max(0, Math.min(1, (ex * dx + ez * dz) / length2));
      return (ex - t * dx) ** 2 + (ez - t * dz) ** 2;
    };
    for (let a = Math.floor(left / BAND); a <= right / BAND; a++) {
      for (let b = Math.floor(top / BAND); b <= bottom / BAND; b++) {
        const key = a + "," + b;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key)!.push(distance2);
      }
    }
    function raster(field: Float32Array, a: number, b: number, step: number, stride: number, rows: number) {
      const firstCol = Math.max(0, Math.ceil((left - a) / step));
      const firstRow = Math.max(0, Math.ceil((top - b) / step));
      for (let r = firstRow; r < rows && b + r * step <= bottom; r++) {
        for (let c = firstCol; c < stride && a + c * step <= right; c++) {
          const i = r * stride + c;
          const d2 = distance2(a + c * step, b + r * step);
          if (d2 < field[i] ** 2) field[i] = Math.sqrt(d2);
        }
      }
    }
    if (ring && horizon) raster(horizon, ring.x0, ring.z0, ring.step, ring.cols, ring.rows);
    for (let a = Math.floor(left / span) * span; a <= right; a += span) {
      for (let b = Math.floor(top / span) * span; b <= bottom; b += span) {
        const tile = tiles.get(a + "," + b);
        if (!tile) continue;
        let field = fields.get(tile);
        if (!field) fields.set(tile, field = new Float32Array(stride ** 2).fill(BAND));
        raster(field, a, b, step, stride, stride);
      }
    }
  }
  for (const tile of data.tiles) {
    for (const { water, level } of tile.shore ?? []) {
      if (level !== 0) continue;
      for (let i = 0; i < water.length; i += 3) {
        const j = i % 9 === 6 ? i - 6 : i + 3;
        if (water[i + 2] === 0 && water[j + 2] === 0)
          segment(water[i], water[i + 1], water[j], water[j + 1]);
      }
    }
  }
  // Offshore triangles have no distance attribute. Cancel their interior
  // edges and ignore artificial cuts on tile and corridor boundaries.
  for (const { points, level, size } of data.offshore ?? []) {
    if (level !== 0) continue;
    const boundary = new Map<string, [number, number, number, number]>();
    for (let i = 0; i < points.length; i += 2) {
      const j = i % 6 === 4 ? i - 4 : i + 2;
      const x = points[i], z = points[i + 1], u = points[j], v = points[j + 1];
      if ((x === u && (x % span === 0 || x % size === 0)) ||
          (z === v && (z % span === 0 || z % size === 0))) continue;
      const a = x + "," + z, b = u + "," + v;
      const key = a < b ? a + ":" + b : b + ":" + a;
      if (!boundary.delete(key)) boundary.set(key, [x, z, u, v]);
    }
    for (const edge of boundary.values()) segment(...edge);
  }
  return { fields, horizon, offshoreDistance };
}

// Coarse surface-model pixels can project a whole headland onto the beach
// where the laser coverage ends. Constrain only replacement samples. A low
// measured neighbour is strong evidence for a beach within a few metres;
// the quadratic term quickly releases that constraint towards the hillside.
export function shapeCoast(
  data: WorldData, water: WaterMesh, fields: Map<Tile, Float32Array>,
  rendered: Map<string, (number | null)[]>, laser: (x: number, z: number) => number | null,
) {
  const { step, cells } = data, stride = cells + 1;
  for (const [tile, field] of fields) {
    const key = tile.x + "," + tile.z;
    const heights = rendered.get(key) ?? tile.heights.slice();
    rendered.set(key, heights);
    for (let i = 0; i < field.length; i++) {
      const d = field[i], h = heights[i];
      if (d >= BAND || h == null) continue;
      const x = tile.x + i % stride * step, z = tile.z + Math.floor(i / stride) * step;
      // Submerged samples are invisible but participate in the shoreline normals.
      if (water.isWater(x, z)) {
        heights[i] = 0;
        continue;
      }
      if (tile.fallback?.[i] !== "1" || h <= 1.5) continue;
      let limit = 1.5 * d;
      const reach = Math.min(14, Math.sqrt(h / 0.06));
      for (let a = step; a <= reach; a += step) {
        for (const [u, v] of [[x - a, z], [x + a, z], [x, z - a], [x, z + a]]) {
          const sample = laser(u, v);
          if (sample !== null && !water.isWater(u, v))
            limit = Math.min(limit, Math.max(0, sample) + a * (0.18 + 0.06 * a));
        }
      }
      const fade = Math.max(0, (d - BAND / 2) / (BAND / 2));
      heights[i] = h - Math.max(0, h - limit) * (1 - fade * fade * (3 - 2 * fade));
    }
    // A cut triangle stores its own copy of each corner, predating the
    // profile lift. Rejoin it to the rendered grid without editing the input.
    for (const patch of tile.shore ?? []) {
      if (patch.level !== 0) continue;
      const land = patch.land.slice();
      for (let i = 0; i < land.length; i += 3) {
        const col = (land[i] - tile.x) / step, row = (land[i + 1] - tile.z) / step;
        if (Number.isInteger(col) && Number.isInteger(row))
          land[i + 2] = heights[row * stride + col] ?? land[i + 2];
      }
      const x = tile.x + patch.cell % cells * step, z = tile.z + Math.floor(patch.cell / cells) * step;
      water.patches.set(x + "," + z, { ...patch, land });
    }
  }
}
