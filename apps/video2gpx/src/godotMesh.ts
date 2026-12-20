// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Terrain } from "./world";

// Each Godot ArrayMesh references its own packed arrays. Keep the triangle order
// and all split vertices (e.g. where the bank and the water share a position).
export function godotMesh(t: Terrain, range: Terrain["ranges"][number]) {
  if (range.objects) return range.objects;
  const { offset, count } = range;
  const local = new Map<number, number>();
  const indices = new Uint32Array(count);
  for (let k = 0; k < count; k++) {
    const source = t.indices[offset + k];
    let index = local.get(source);
    if (index === undefined) {
      index = local.size;
      local.set(source, index);
    }
    indices[k] = index;
  }
  const positions = new Float32Array(local.size * 3);
  const slopes = new Float32Array(local.size * 2);
  const surface = new Float32Array(local.size * 2);
  for (const [source, i] of local) {
    for (let d = 0; d < 3; d++) positions[i * 3 + d] = t.vertices[source * 3 + d];
    slopes[i * 2] = t.slopes[source * 2];
    slopes[i * 2 + 1] = t.slopes[source * 2 + 1];
    surface[i * 2] = t.edges[source];
    surface[i * 2 + 1] = t.water[source];
  }
  return { positions, slopes, surface, indices };
}
