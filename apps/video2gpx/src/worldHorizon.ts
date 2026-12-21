// SPDX-License-Identifier: AGPL-3.0-or-later
// The terrain out to the horizon (ADR 0231, ADR 0232): two coarse rings around the corridor, drawn behind it.
// The near ring (20 m) leaves out what the corridor covers, the far ring (100 m) what the near ring covers.
// Where a ring reaches under the finer layer its vertices take that layer's height, lower, so the seam
// closes without the coarse surface poking through. Sea level (Copernicus 0 m) is drawn as water.
import { BAND } from "./worldCoast";
import type { ObjectMesh } from "./world";

export interface HorizonRing { x0: number; z0: number; step: number; cols: number; rows: number; heights: (number | null)[] }

type Height = (x: number, z: number) => number | null;
const CHUNK = 48, SEA = 0.5;

function sampler(ring: HorizonRing): Height {
  const { x0, z0, step, cols, rows, heights } = ring;
  return (x, z) => {
    const u = (x - x0) / step, v = (z - z0) / step;
    if (u < 0 || v < 0 || u > cols - 1 || v > rows - 1) return null;
    const c = Math.min(cols - 2, Math.floor(u)), r = Math.min(rows - 2, Math.floor(v));
    const a = heights[r * cols + c], b = heights[r * cols + c + 1], d = heights[(r + 1) * cols + c], e = heights[(r + 1) * cols + c + 1];
    if (a == null || b == null || d == null || e == null) return null;
    const fu = u - c, fv = v - r;
    return ((a * (1 - fu) + b * fu) * (1 - fv) + (d * (1 - fu) + e * fu) * fv) / 10;
  };
}

/** Meshes of one ring; `finer` is the layer it gives way to. */
function ring(r: HorizonRing, finer: Height, sink: number, coast?: Float32Array, offshore?: Height, capture?: (height: Height) => void): { x: number; z: number; mesh: ObjectMesh }[] {
  const { x0, z0, step, cols, rows, heights } = r;
  const y = new Float32Array(cols * rows), wet = new Uint8Array(cols * rows), under = new Uint8Array(cols * rows), known = new Uint8Array(cols * rows);
  for (let i = 0; i < cols * rows; i++) {
    const x = x0 + (i % cols) * step, z = z0 + Math.floor(i / cols) * step;
    const inner = finer(x, z), h = heights[i];
    if (inner !== null) { y[i] = inner - sink; under[i] = known[i] = 1; continue; }
    if (h == null) continue;
    known[i] = 1;
    // Where a separate mapped sea exists it owns the surface. Otherwise
    // mixed 20 m height pixels form a staircase above the water plane.
    if (offshore?.(x, z) === 0) {
      // Continue a steep slope below the surface. A shallow skirt here
      // would project almost the entire coarse cell out into the sea.
      const distance = coast?.[i] ?? BAND;
      let grade = 0.12;
      if (coast && distance < BAND) {
        for (const j of [i - 1, i + 1, i - cols, i + cols]) {
          if (Math.abs(j % cols - i % cols) > 1 || heights[j] == null) continue;
          grade = Math.max(grade, heights[j]! / 10 / Math.max(4, coast[j]));
        }
      }
      y[i] = -Math.max(0.15, distance * Math.min(grade, 3));
    } else if (coast && coast[i] < BAND) {
      y[i] = Math.max(0.06, h / 10);
    } else if (h / 10 <= SEA) { y[i] = 0; wet[i] = 1; } else y[i] = h / 10;
  }
  // Scenery needs the actual triangles, including the lowered seam and shoreline.
  capture?.((x, z) => {
    const u = (x - x0) / step, v = (z - z0) / step;
    const c = Math.floor(u), r = Math.floor(v);
    if (c < 0 || r < 0 || c >= cols-1 || r >= rows-1) return null;
    const a = r*cols+c, b = a+1, d = a+cols, e = d+1;
    if (![a,b,d,e].every(i => known[i] && !wet[i]) || [a,b,d,e].every(i => under[i])) return null;
    const dx = u-c, dz = v-r;
    return dx+dz <= 1 ? y[a]+dx*(y[b]-y[a])+dz*(y[d]-y[a]) : y[e]+(1-dx)*(y[d]-y[e])+(1-dz)*(y[b]-y[e]);
  });
  const out: { x: number; z: number; mesh: ObjectMesh }[] = [];
  for (let r0 = 0; r0 < rows - 1; r0 += CHUNK) for (let c0 = 0; c0 < cols - 1; c0 += CHUNK) {
    const r1 = Math.min(rows - 1, r0 + CHUNK), c1 = Math.min(cols - 1, c0 + CHUNK);
    const local = new Map<number, number>(), index: number[] = [];
    const at = (i: number) => { let k = local.get(i); if (k === undefined) { k = local.size; local.set(i, k); } return k; };
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      if (!known[a] || !known[b] || !known[d] || !known[e]) continue;
      if (under[a] && under[b] && under[d] && under[e]) continue;
      index.push(at(a), at(d), at(b), at(b), at(d), at(e));
    }
    if (!index.length) continue;
    const n = local.size, positions = new Float32Array(3 * n), slopes = new Float32Array(2 * n), surface = new Float32Array(2 * n);
    for (const [i, k] of local) {
      const c = i % cols, r = Math.floor(i / cols);
      positions.set([x0 + c * step, y[i], z0 + r * step], 3 * k);
      const left = c ? y[i - 1] : y[i], right = c < cols - 1 ? y[i + 1] : y[i];
      const up = r ? y[i - cols] : y[i], down = r < rows - 1 ? y[i + cols] : y[i];
      slopes[2 * k] = (left - right) / (2 * step);
      slopes[2 * k + 1] = (up - down) / (2 * step);
      surface[2 * k] = 100 + (BAND - (coast?.[i] ?? BAND));
      surface[2 * k + 1] = wet[i] ? 24 : -1;
    }
    out.push({ x: x0 + (c0 + c1) / 2 * step, z: z0 + (r0 + r1) / 2 * step, mesh: { positions, slopes, surface, indices: Uint32Array.from(index) } });
  }
  return out;
}

/** The horizon meshes around a corridor whose ground is `corridor`. */
export function horizonMeshes(rings: HorizonRing[], corridor: Height, coast?: Float32Array, offshore?: Height, capture?: (height: Height) => void) {
  const [near, far] = rings;
  const nearHeight = near ? sampler(near) : () => null;
  return [
    // Never under the corridor: a 20 m mean cuts through terraces the laser shows (ADR 0232).
    ...(near ? ring(near, corridor, 3, coast, offshore, capture) : []),
    ...(far ? ring(far, (x, z) => corridor(x, z) ?? nearHeight(x, z), 1) : []),
  ];
}
