// SPDX-License-Identifier: AGPL-3.0-or-later

// All positions here are in the same east/south plane as the terrain grid.
// A paved strip is convex while both shoulders advance along both normals.
export type Plan = { x: number; z: number };
export type GroundPoint = Plan & { y: number; edge: number; index?: number };
export type Footprint = {
  outline: Plan[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

export function footprint(left: Plan, right: Plan, nextLeft: Plan, nextRight: Plan): Footprint {
  const outline = [left, nextLeft, nextRight, right];
  const xs = outline.map((p) => p.x),
    zs = outline.map((p) => p.z);
  return { outline, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

// Subtract the union of the swept shoulders from an existing terrain face.
// Keep the original slopes on new edges, including cuts across grid seams.
// Each clipping plane emits its outside piece once. Only the remaining
// inside polygon needs testing against the next side of this road segment.
export function outsideRoad(face: GroundPoint[], cuts: Footprint[], emit: (p: GroundPoint[]) => void, start = 0) {
  let minX = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity;
  for (const p of face) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  outer: for (let k = start; k < cuts.length; k++) {
    const cut = cuts[k];
    if (maxX <= cut.minX || minX >= cut.maxX || maxZ <= cut.minZ || minZ >= cut.maxZ) continue;
    const ring = cut.outline;
    let mask = 0;
    for (let j = 0; j < 4; j++) {
      const a = ring[j],
        b = ring[(j + 1) % 4];
      const dx = b.x - a.x,
        dz = b.z - a.z;
      let inside = false;
      for (const p of face) {
        const s = dx * (p.z - a.z) - dz * (p.x - a.x);
        if (s > 1e-9) inside = true;
        if (s < -1e-9) mask |= 1 << j;
      }
      if (!inside) continue outer;
    }
    if (!mask) return;
    // Also test the terrain face's separating axes. A triangle next to
    // a corner can straddle two extended road lines without touching the
    // strip. Splitting it would introduce a T junction after float packing.
    for (let i = 0; i < face.length; i++) {
      const a = face[i],
        b = face[(i + 1) % face.length];
      const dx = b.x - a.x,
        dz = b.z - a.z;
      const c = face[(i + 2) % face.length];
      const sign = Math.sign(dx * (c.z - a.z) - dz * (c.x - a.x));
      if (!sign) continue;
      if (ring.every((p) => sign * (dx * (p.z - a.z) - dz * (p.x - a.x)) <= 1e-10)) continue outer;
    }
    let rest = face;
    // Cut along the continuous shoulder lines before the transverse ends.
    for (const j of [0, 2, 1, 3]) {
      if (rest.length < 3) break;
      if (!(mask & (1 << j))) continue;
      const a = ring[j],
        b = ring[(j + 1) % 4];
      const dx = b.x - a.x,
        dz = b.z - a.z;
      const keep: GroundPoint[] = [],
        inner: GroundPoint[] = [];
      let prev = rest[rest.length - 1],
        s = dx * (prev.z - a.z) - dz * (prev.x - a.x);
      for (const p of rest) {
        const t = dx * (p.z - a.z) - dz * (p.x - a.x);
        if (s * t < 0) {
          const f = s / (s - t);
          const hit = {
            x: prev.x + f * (p.x - prev.x),
            z: prev.z + f * (p.z - prev.z),
            y: prev.y + f * (p.y - prev.y),
            edge: prev.edge + f * (p.edge - prev.edge),
          };
          keep.push(hit);
          inner.push(hit);
        }
        if (t <= 0) keep.push(p);
        if (t >= 0) inner.push(p);
        prev = p;
        s = t;
      }
      if (keep.length >= 3) outsideRoad(keep, cuts, emit, k + 1);
      rest = inner;
    }
    return;
  }
  emit(face);
}
