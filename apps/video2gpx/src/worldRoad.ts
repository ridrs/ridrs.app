// SPDX-License-Identifier: AGPL-3.0-or-later
import { footprint, outsideRoad, type GroundPoint, type Footprint } from "./worldRoadCut";
import Delaunator from "delaunator";
import { clipBank, type WaterMesh } from "./worldWater";
import { Edges, FADE } from "./worldEdges";

type ShapedPoint = GroundPoint & { wall?: number; terrace?: boolean; shaped?: boolean; face?: boolean };
import type { WorldData } from "./world";

// Right-positive offset from the road axis to the GPX line and signed curvature in 1/m.
// A tunnel keeps its roof. A bridge spans the original ground.
export type RoadSample = [
  height: number,
  offset: number,
  halfWidth: number,
  curvature: number,
  structure: -1 | 0 | 1,
  officialWeight?: number,
];

const clamp = (t: number) => Math.max(0, Math.min(1, t));
function ease(t: number) {
  t = clamp(t);
  return t * t * (3 - 2 * t);
}

function section(route: WorldData["route"], road: RoadSample[], i: number) {
  const [, x, z] = route[i],
    [height, offset, width, k, , officialWeight = 0] = road[i];
  const first = i === 0 || route[i][0] - route[i - 1][0] > 25;
  const last = i === route.length - 1 || route[i + 1][0] - route[i][0] > 25;
  const a = route[first ? i : i - 1],
    b = route[last ? i : i + 1];
  const dx = b[1] - a[1],
    dz = b[2] - a[2],
    len = Math.hypot(dx, dz) || 1;
  let nx = -dz / len,
    nz = dx / len;
  // At a cut use the local tangent, not the chord into the next piece.
  // Reflect the second chord's heading by half the local turn for equal
  // spacing, weighted by chord length for a shorter terminal interval.
  if (first !== last) {
    const c = route[i + (first ? 2 : -2)],
      middle = first ? b : a;
    if (c && Math.abs(c[0] - middle[0]) <= 25) {
      const ex = (c[1] - middle[1]) * (first ? 1 : -1),
        ez = (c[2] - middle[2]) * (first ? 1 : -1);
      const turn = Math.atan2(dx * ez - dz * ex, dx * ex + dz * ez);
      if (Math.abs(turn) < Math.PI / 2) {
        const angle = Math.atan2(dz, dx) - (turn * len) / (len + Math.hypot(ex, ez));
        nx = -Math.sin(angle);
        nz = Math.cos(angle);
      }
    }
  }
  // Blend the two-sided crown into a single plane falling towards the bend.
  const bend = ease((Math.abs(k) - 1 / 240) / (1 / 45 - 1 / 240));
  const bank = -Math.sign(k) * bend * (0.025 + 0.025 * ease(Math.abs(k) * 25));
  const crown = 0.025 * (1 - bend);
  // Limit off-tracking allowance on very tight radii. Keep the GPX on the paved surface.
  // The mapped cross section already includes widening. Only widen the estimated share.
  const extra = Math.min(1.2, 20 * Math.abs(k)) * bend * (1 - officialWeight);
  const left = Math.max(width + (k < 0 ? extra : 0), -offset + 0.4);
  const right = Math.max(width + (k > 0 ? extra : 0), offset + 0.4);
  // Shorten the blend on the inside before the normals converge.
  const inside = Math.max(2, Math.min(blend, 0.75 / Math.max(1e-6, Math.abs(k)) - width - extra));
  return {
    distance: route[i][0],
    x,
    z,
    nx,
    nz,
    offset,
    height,
    bank,
    crown,
    left,
    right,
    leftReach: k < 0 ? inside : blend,
    rightReach: k > 0 ? inside : blend,
  };
}

type Kind = RoadSample[4];
type Banks = NonNullable<WorldData["streetBanks"]>[number];
type Section = ReturnType<typeof section> & {
  banks?: Banks[number];
  leftMargin?: number;
  rightMargin?: number;
};
type Segment = {
  a: Section;
  b: Section;
  kind: Kind;
  cut: Footprint;
  from: GroundPoint[];
  to: GroundPoint[];
  sideRoad: boolean;
  startCap: boolean;
  endCap: boolean;
};
type Cell = { segments: Segment[]; points: number[] };
type Range = { offset: number; count: number };
type Grid = Map<string, Cell>;
type Ground = (x: number, z: number) => number | null;
const blend = 6;
const shoulder = 0.55;
// A laser terrace already has a bank. Preserve it beyond this distance
// from the outer shoulder instead of flattening the entire hillside.
const terraceBlend = 1.8;
export const STREET_BANK = -1.25;
export const STREET_PAVEMENT = -1.5;
const bankReach = 2.5 * terraceBlend;

// Cubic Hermite in plan. The ride profile stays linear like the exported elevations.
function between(a: Section, b: Section, t: number): Section {
  const u = 1 - t,
    length = Math.hypot(b.x - a.x, b.z - a.z);
  const mix = (x: number, y: number) => u * x + t * y;
  const h = t * t * (3 - 2 * t);
  const x = a.x + h * (b.x - a.x) + length * t * u * (u * a.nz - t * b.nz);
  const z = a.z + h * (b.z - a.z) - length * t * u * (u * a.nx - t * b.nx);
  const nx = mix(a.nx, b.nx),
    nz = mix(a.nz, b.nz),
    len = Math.hypot(nx, nz) || 1;
  const relief = (side: number) => {
    const p = a.banks?.[side], q = b.banks?.[side];
    return p == null || q == null ? null : mix(p, q);
  };
  return {
    banks: a.banks && b.banks ? [relief(0), relief(1)] : undefined,
    distance: mix(a.distance, b.distance),
    x,
    z,
    nx: nx / len,
    nz: nz / len,
    offset: mix(a.offset, b.offset),
    height: mix(a.height, b.height),
    leftReach: mix(a.leftReach, b.leftReach),
    rightReach: mix(a.rightReach, b.rightReach),
    bank: mix(a.bank, b.bank),
    crown: mix(a.crown, b.crown),
    left: mix(a.left, b.left),
    right: mix(a.right, b.right),
  };
}

function rail(p: Section, d: number): GroundPoint {
  const edge = d < 0 ? -d - p.left : d - p.right;
  const lateral = Math.max(-p.left, Math.min(p.right, d));
  const y =
    p.height +
    p.bank * (lateral - p.offset) -
    p.crown * (Math.abs(lateral) - Math.abs(p.offset)) -
    0.05 * Math.max(0, edge);
  // Snap once, before clipping. Tiny differences between the GPU and CPU
  // otherwise leave slivers along long routes and at tile borders.
  const snap = (x: number) => (Math.abs(x) < 1e-7 ? 0 : Math.fround(x));
  return { x: snap(p.x + p.nx * (d - p.offset)), z: snap(p.z + p.nz * (d - p.offset)), y, edge };
}

export function crossSection(p: Section) {
  return [
    -p.left - (p.leftMargin ?? shoulder),
    -p.left,
    Math.min(0, p.offset),
    Math.max(0, p.offset),
    p.right,
    p.right + (p.rightMargin ?? shoulder),
  ].map((d) => rail(p, d));
}

// Every original station survives. Also sample the Hermite plan in bends
// and keep a row inside even a single short structure interval.
export function roadSections(data: Pick<WorldData, "route" | "road">, street?: { banks?: Banks }) {
  const { route, road = [] } = data;
  const stations: Section[] = road.map((_, i) => section(route, road, i));
  const banks = street?.banks;
  if (banks) stations.forEach((s, i) => { s.banks = banks[i]; });
  const path: { a: Section; b: Section; kind: Kind }[] = [];
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1],
      b = stations[i];
    const distance = route[i][0] - route[i - 1][0];
    if (distance > 25) continue;
    const prev = road[i - 1][4],
      next = road[i][4];
    // A single marked station still has a finite footprint. Longer runs
    // retain the exact first and last marked sections as their joins.
    const before = prev && prev !== next && road[i - 2]?.[4] !== prev;
    const after = next && next !== prev && road[i + 1]?.[4] !== next;
    const turn = Math.hypot(b.nx - a.nx, b.nz - a.nz);
    let n = Math.max(1, Math.ceil(turn / 0.1), Math.ceil(distance / 2), prev && next ? 2 : 1);
    // Only secondary roads have a free vertical profile between samples.
    // Harmonic mean slopes keep a monotone interval monotone and put a
    // horizontal tangent at a crest. Never span a break in laser coverage.
    let start = 0, end = 0;
    if (street) {
      const grade = (b.height - a.height) / distance;
      const tangent = (p: Section | undefined, q: Section | undefined) => {
        if (!p || !q || q.distance - p.distance > 25) return grade;
        const slope = (q.height - p.height) / (q.distance - p.distance);
        return slope * grade > 0 ? 2 * slope * grade / (slope + grade) : 0;
      };
      start = tangent(stations[i - 2], a) - grade;
      end = tangent(b, stations[i + 1]) - grade;
      // The middle control point of the derivative is grade - start - end.
      // Keep that control inside the same grade budget as the laser fit.
      const peak = -Math.sign(grade) * (start + end);
      if (peak > 0) {
        const scale = clamp((0.35 - Math.abs(grade)) / peak);
        start *= scale;
        end *= scale;
      }
      n = Math.max(n, Math.min(6, Math.ceil((Math.abs(start) + Math.abs(end)) / 0.04)));
    }
    if (before || after) n = 2 * Math.max(2, Math.ceil(n / 2));
    let last = a;
    for (let j = 1; j <= n; j++) {
      const t = j / n;
      const row = j === n ? b : between(a, b, t);
      if (street && j < n) {
        row.height += distance * t * (1 - t) * ((1 - t) * start - t * end);
      }
      const kind = prev === next ? prev : before && j <= n / 2 ? prev : after && j > n / 2 ? next : 0;
      path.push({ a: last, b: row, kind });
      last = row;
    }
  }
  // Intersect consecutive section normals. Their intersection is the
  // maximum available inside radius measured from each GPX point, even
  // where the smoothed map curvature misses a short, much sharper turn.
  // Leave 10% of the forward motion for the innermost shoulder.
  const limited = { left: new Set<Section>(), right: new Set<Section>() };
  function narrow(p: Section, side: "left" | "right", width: number) {
    const shift = side === "right" ? p.offset : -p.offset;
    // On a very tight side street the inside verge alone can be wider
    // than the remaining turn radius. Keep it inside the same safe sweep.
    if (street && width < 0.4) {
      const margin = side === "left" ? "leftMargin" : "rightMargin";
      p[margin] = Math.min(p[margin] ?? shoulder, Math.max(0, width + shoulder - 0.4));
    }
    const safe = Math.max(0.4, shift + 0.4, width);
    if (safe < p[side]) {
      p[side] = safe;
      limited[side].add(p);
    }
  }
  for (const { a, b } of path) {
    const turn = a.nx * b.nz - a.nz * b.nx;
    if (Math.abs(turn) < 1e-6) continue;
    const dx = b.x - a.x,
      dz = b.z - a.z;
    const limit = (p: Section, q: Section) => {
      const room = (0.9 * (dx * q.nz - dz * q.nx)) / Math.abs(turn) - shoulder;
      if (turn > 0) narrow(p, "right", p.offset + room);
      else narrow(p, "left", -p.offset + room);
    };
    limit(a, b);
    limit(b, a);
  }
  // Taper a local reduction into its neighbours without propagating it
  // across a cut or increasing any of the safe widths.
  const taper = (a: Section, b: Section) => {
    // Base widening on the travel of the inner shoulder. It can almost
    // stop at the apex, where widening by GPX distance produces a spike.
    for (const side of ["left", "right"] as const) {
      if (!limited[side].has(a)) continue;
      const d = (side === "left" ? -1 : 1) * (a[side] + shoulder);
      const dx = b.x - a.x + b.nx * (d - b.offset) - a.nx * (d - a.offset);
      const dz = b.z - a.z + b.nz * (d - b.offset) - a.nz * (d - a.offset);
      narrow(b, side, a[side] + 0.15 * Math.hypot(dx, dz));
    }
  };
  for (const { a, b } of path) taper(a, b);
  for (let i = path.length - 1; i >= 0; i--) taper(path[i].b, path[i].a);
  return path;
}

// Measure from the actual outer shoulder, including widening and the
// shortened inside of a turn. Only the ground outside the strip is blended.
function bankAt(
  segments: Segment[],
  x: number,
  z: number,
  raw: number,
  level?: number,
  seamOnly = false,
): ShapedPoint {
  // Adjacent terraces can be metres apart vertically with only a narrow
  // slope in between. A nearest-only choice introduces a step at the bisector.
  // Blend short, inverse-distance influences. Weight by segment length so
  // that extra tessellation in a tight bend does not amplify its influence.
  let correction = 0, sum = 0, streetDistance = Infinity;
  let bankDelta = 0, bankWeight = 0, bankMix = 0;
  let streetSeam = false;
  function support(d2: number, h: number, length: number) {
    const d = Math.sqrt(d2);
    const w = length * (1 - ease(d / terraceBlend)) / Math.max(d2, 1e-10);
    correction += w * (h - raw);
    sum += w;
  }
  let nearest = seamOnly ? 1e-10 : Infinity,
    y = raw,
    edge = seamOnly ? Infinity : 100;
  for (const seg of segments) {
    const { a, b, from, to } = seg;
    for (const i of [0, 5]) {
      const p = from[i],
        q = to[i];
      const dx = q.x - p.x,
        dz = q.z - p.z;
      const t = clamp(((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1));
      const u = x - p.x - t * dx,
        v = z - p.z - t * dz;
      const d2 = u * u + v * v;
      if (seg.sideRoad && !seamOnly) {
        streetDistance = Math.min(streetDistance, d2);
        if (d2 < terraceBlend ** 2) support(d2, p.y + t * (q.y - p.y), Math.hypot(dx, dz));
        if (a.banks && b.banks && d2 < bankReach ** 2 && level === undefined) {
          // The two native samples sit on the outer rails. Across the rail
          // fade back to the tile. Along it weight clamped ends less.
          const side = i === 0 ? 0 : 1;
          const h = a.banks[side], k = b.banks[side];
          const len = Math.hypot(dx, dz);
          if (h !== null && k !== null && len > 0) {
            const across = (i === 0 ? -1 : 1) * (v * dx - u * dz) / len;
            const along = (u * dx + v * dz) / len;
            const falloff = across > terraceBlend ? bankReach - terraceBlend : terraceBlend;
            const fade = 1 - ease(Math.hypot((across - terraceBlend) / falloff, along / terraceBlend));
            bankDelta += fade * len * ((1 - t) * h + t * k);
            bankWeight += fade * len;
            bankMix = Math.max(bankMix, fade);
          }
        }
        continue;
      }
      if (d2 >= nearest) continue;
      nearest = d2;
      streetSeam = seg.sideRoad;
      const dist = Math.sqrt(d2);
      const reach =
        i === 0 ? a.leftReach + t * (b.leftReach - a.leftReach) : a.rightReach + t * (b.rightReach - a.rightReach);
      const h = p.y + t * (q.y - p.y);
      const weight =
        (1 - ease(dist / (reach - shoulder))) *
        (level === undefined || dist < 0.002 ? 1 : ease(Math.abs(raw - level) / 0.5));
      edge = shoulder + dist;
      y = raw + weight * (h - raw);
      if (seg.kind) edge = 100;
    }
    // A disconnected cut or the end of the route also has a transverse seam.
    if (!seg.startCap && !seg.endCap) continue;
    for (const row of [from, to]) {
      if (row === from ? !seg.startCap : !seg.endCap) continue;
      for (let j = 1; j < row.length; j++) {
        const p = row[j - 1],
          q = row[j];
        const dx = q.x - p.x,
          dz = q.z - p.z;
        const t = clamp(((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1));
        const u = x - p.x - t * dx,
          v = z - p.z - t * dz;
        const d2 = u * u + v * v;
        if (seg.sideRoad && !seamOnly) {
          streetDistance = Math.min(streetDistance, d2);
          if (d2 < terraceBlend ** 2) support(d2, p.y + t * (q.y - p.y), Math.hypot(dx, dz));
          continue;
        }
        if (d2 >= nearest) continue;
        nearest = d2;
        streetSeam = seg.sideRoad;
        const dist = Math.sqrt(d2);
        const weight = level === undefined || dist < 0.002 ? 1 : ease(Math.abs(raw - level) / 0.5);
        y = raw + (p.y + t * (q.y - p.y) - raw) * (1 - ease(dist / blend)) * weight;
        edge = seg.kind ? 100 : shoulder + dist;
      }
    }
  }
  if (bankWeight > 0) {
    y += ease(Math.sqrt(nearest) / (blend - shoulder)) * bankMix * bankDelta / bankWeight;
  }
  if (sum > 0 && nearest > 1e-10) {
    const dry = level === undefined || streetDistance < .002 ** 2 ? 1 : ease(Math.abs(raw - level) / .5);
    const weight = dry * ease(Math.sqrt(nearest) / .5);
    y += weight * (correction + sum * (raw - y)) / (1 + sum);
  }
  if (streetDistance < Infinity) edge = Math.min(edge, shoulder + Math.sqrt(streetDistance));
  const terrace = seamOnly ? streetSeam : streetDistance <= (terraceBlend + 0.005) ** 2 && streetDistance < nearest;
  return { x, z, y, edge, terrace };
}

export function streetSections(street: NonNullable<WorldData["streets"]>[number], banks?: Banks) {
  let distance = 0;
  const route: WorldData["route"] = [];
  const road: RoadSample[] = [];
  for (const [x, y, z, halfWidth] of street) {
    const prev = route.at(-1);
    if (prev) distance += Math.hypot(x - prev[1], z - prev[2]);
    route.push([distance, x, z]);
    road.push([y, 0, halfWidth, 0, 0]);
  }
  return roadSections({ route, road }, { banks });
}

function corridor(data: WorldData, water: WaterMesh, ground: Ground, edges: Edges) {
  const { step } = data;
  const grid: Grid = new Map();
  const path = roadSections(data);
  const mainCount = path.length;
  // Cut all strips out of the same terrain. Each run has its own end caps and
  // normals, so neither a junction nor a laser gap creates a connecting chord.
  for (const [i, street] of (data.streets ?? []).entries()) {
    for (const segment of streetSections(street, data.streetBanks?.[i])) path.push(segment);
  }
  const rows = new Map<Section, GroundPoint[]>();
  function pavement(p: Section) {
    let row = rows.get(p);
    if (!row) {
      row = crossSection(p);
      if (p.banks) {
        // Work in residuals against the coarse grid. Spreading the absolute
        // rail height outwards would flatten the slope a second time.
        const delta = (d: number, h: number | null) => {
          if (h === null) return null;
          const { x, z } = rail(p, d);
          const base = ground(x, z);
          return base === null ? null : p.height + h - base;
        };
        const distance = shoulder + terraceBlend;
        p.banks = [delta(-p.left - distance, p.banks[0]), delta(p.right + distance, p.banks[1])];
      }
      rows.set(p, row);
    }
    return row;
  }
  const segments: Segment[] = [];
  for (const [i, { a, b, kind }] of path.entries()) {
    const from = pavement(a),
      to = pavement(b);
    const cut = footprint(from[0], from[5], to[0], to[5]);
    const sideRoad = i >= mainCount;
    const segment = { a, b, kind, cut, from, to, sideRoad, startCap: path[i - 1]?.b !== a, endCap: path[i + 1]?.a !== b };
    segments.push(segment);
    const reach = sideRoad ? (a.banks ? bankReach : terraceBlend) : blend;
    const x0 = Math.floor((cut.minX - reach) / step) * step,
      z0 = Math.floor((cut.minZ - reach) / step) * step;
    for (let x = x0; x <= cut.maxX + reach; x += step) {
      for (let z = z0; z <= cut.maxZ + reach; z += step) {
        const key = x + "," + z;
        let cell = grid.get(key);
        if (!cell) {
          cell = { segments: [], points: [] };
          grid.set(key, cell);
        }
        cell.segments.push(segment);
      }
    }
  }
  function snap(value: number) {
    const line = Math.round(value / step) * step;
    return Math.abs(value - line) < 1e-6 ? line : Math.fround(value);
  }
  function add(x: number, z: number) {
    x = snap(x);
    z = snap(z);
    const ox = Math.floor(x / step) * step,
      oz = Math.floor(z / step) * step;
    for (let i = ox; i >= x - step; i -= step) {
      for (let j = oz; j >= z - step; j -= step) grid.get(i + "," + j)?.points.push(x, z);
    }
  }
  function line(a: GroundPoint, b: GroundPoint, pitch = Infinity) {
    const { x, z } = a,
      dx = b.x - x,
      dz = b.z - z;
    add(x, z);
    add(b.x, b.z);
    // Keep triangles from jumping over the base of a narrow, steep bank.
    const n = Math.ceil(Math.hypot(dx, dz) / pitch);
    for (let i = 1; i < n; i++) add(x + dx * i / n, z + dz * i / n);
    for (let u = Math.ceil(Math.min(x, b.x) / step) * step; dx && u < Math.max(x, b.x); u += step)
      add(u, z + (dz * (u - x)) / dx);
    for (let v = Math.ceil(Math.min(z, b.z) / step) * step; dz && v < Math.max(z, b.z); v += step)
      add(x + (dx * (v - z)) / dz, v);
  }
  // Keep the original route caps for structure heights. At a water crossing
  // the synthetic valley floor ends early and the cut shore continues beneath
  // the deck. Both meshes must include the same transverse end row.
  const { relief, approaches } = structureGround(segments, ground, water);
  const overWater = new Set(
    segments.filter((s) => s.kind === 1 && !approaches.has(s.a) && !approaches.has(s.b) && water.crosses(s.cut)),
  );
  const joins = new Set<Section>();
  for (const { a, b } of overWater) {
    joins.add(a);
    joins.add(b);
  }
  for (const seg of segments) {
    const { a, b, from, to } = seg;
    for (const i of [0, 5]) {
      line(from[i], to[i]);
      for (const f of a.banks ? [0.45, 1, bankReach / terraceBlend] : [0.45, 1]) {
        const at = (p: Section) => {
          const reach = seg.sideRoad ? shoulder + f * terraceBlend : f * (i === 0 ? p.leftReach : p.rightReach);
          return rail(p, i === 0 ? -p.left - reach : p.right + reach);
        };
        line(at(a), at(b));
      }
    }
    for (const row of [from, to]) {
      if (!joins.has(row === from ? a : b) && (row === from ? !seg.startCap : !seg.endCap)) continue;
      for (let j = 1; j < row.length; j++) line(row[j - 1], row[j]);
    }
  }
  // Terrain edges: every cell their correction reaches is triangulated again,
  // so no corrected corner is shared with an unmodified raster quad.
  for (const seg of edges.segments) {
    const r = edges.reach(seg) + step;
    const bx = seg.ax + seg.ux * seg.len,
      bz = seg.az + seg.uz * seg.len;
    for (let x = Math.floor((Math.min(seg.ax, bx) - r) / step) * step; x <= Math.max(seg.ax, bx) + r; x += step)
      for (let z = Math.floor((Math.min(seg.az, bz) - r) / step) * step; z <= Math.max(seg.az, bz) + r; z += step) {
        const key = x + "," + z;
        if (!grid.has(key)) grid.set(key, { segments: [], points: [] });
      }
  }
  // Foot and crown share their subdivisions, so the narrow face between
  // them is triangulated across, never skipped by a longer triangle.
  const fixed = new Map<string, number>();
  for (const { id, kind, points, steps } of edges.rails()) {
    const tag = kind === undefined ? undefined : 2 * id + kind;
    const mark = (x: number, z: number) => {
      add(x, z);
      if (tag !== undefined) fixed.set(snap(x) + "," + snap(z), tag);
    };
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1],
        q = points[i],
        n = steps[i - 1];
      for (let j = 0; j <= n; j++) mark(p.x + ((q.x - p.x) * j) / n, p.z + ((q.z - p.z) * j) / n);
      const dx = q.x - p.x,
        dz = q.z - p.z;
      for (let u = Math.ceil(Math.min(p.x, q.x) / step) * step; dx && u < Math.max(p.x, q.x); u += step)
        mark(u, p.z + (dz * (u - p.x)) / dx);
      for (let v = Math.ceil(Math.min(p.z, q.z) / step) * step; dz && v < Math.max(p.z, q.z); v += step)
        mark(p.x + (dx * (v - p.z)) / dz, v);
    }
  }
  return { grid, segments, overWater, joins, relief, fixed };
}

// The terrain under a bridge or above a tunnel has the same topology as
// the pavement. Thus the sign of the separation holds throughout a triangle,
// even between samples on a steep slope. Only the two end rows coincide.
function structureGround(segments: Segment[], ground: Ground, water: WaterMesh) {
  const relief = new Map<Section, GroundPoint[]>();
  const approaches = new Set<Section>();
  for (let i = 0; i < segments.length; ) {
    const { kind } = segments[i];
    if (!kind) {
      i++;
      continue;
    }
    let end = i;
    const distance = [0];
    while (end < segments.length && segments[end].kind === kind && (end === i || !segments[end].startCap)) {
      const { a, b } = segments[end++];
      distance.push(distance[distance.length - 1] + Math.hypot(b.x - a.x, b.z - a.z));
    }
    const length = distance[distance.length - 1];
    // Sample just inside the span so a grid-aligned water boundary gives
    // the same result at either end. A dry approach already has a bank.
    const flooded = (a: Section, b: Section) => {
      const x = a.x + (b.x - a.x) * 0.001,
        z = a.z + (b.z - a.z) * 0.001;
      return water.isWater(x, z);
    };
    const startWet = kind === 1 && !segments[i].startCap && flooded(segments[i].a, segments[i].b);
    const endWet = kind === 1 && !segments[end - 1].endCap && flooded(segments[end - 1].b, segments[end - 1].a);
    for (let j = i; j <= end; j++) {
      const { a, b, from, to } = segments[Math.min(j, end - 1)];
      const row = j === end ? to : from;
      const s = distance[j - i];
      // Only a connection to another roadway is an abutment. A preview
      // beginning in mid-span must keep the original air below the deck.
      const gap = Math.min(segments[i].startCap ? Infinity : s, segments[end - 1].endCap ? Infinity : length - s);
      const weight = ease(gap / Math.min(4, length / 2));
      if (weight < 1 && (s < length / 2 ? startWet : endWet)) approaches.add(j === end ? b : a);
      relief.set(
        j === end ? b : a,
        row.map(({ x, z, y }) => {
          const raw = water.bankHeight(x, z) ?? ground(x, z) ?? y;
          const target = kind === 1 ? Math.min(raw, y - 0.5) : Math.max(raw, y + 1);
          return { x, z, y: y + weight * (target - y), edge: 100 };
        }),
      );
    }
    i = end;
  }
  return { relief, approaches };
}

export class RoadMesh {
  readonly positions: number[] = [];
  readonly edges: number[] = [];
  private banks: [number, number, number][] = [];
  readonly indices: number[] = [];
  readonly ranges: (Range & { x: number; z: number })[] = [];
  readonly cells = new Map<string, Range>();
  private pavement = new Map<string, Range[]>();
  private relief = new Map<string, Range[]>();
  private strips: Range[] = [];
  private streetVertices: Range[] = [];
  // Vertices whose height a terrain edge changed, and the duplicated
  // vertices of wall faces. Their lighting follows the mesh, not the raster.
  readonly shaped: number[] = [];
  private faces: number[] = [];
  private terraces: number[] = [];

  private vertex(p: ShapedPoint) {
    if (p.index === undefined) {
      p.index = this.edges.length;
      this.positions.push(p.x, p.y, p.z);
      this.edges.push(p.edge);
      if (p.shaped || p.face) this.shaped.push(p.index);
      if (p.face) this.faces.push(p.index);
      if (p.terrace) this.terraces.push(p.index);
    }
    return p.index;
  }

  // A steep triangle that a terrain edge shaped is part of a wall face, however
  // other lines cut the face. Separate vertices keep its crease sharp and its
  // shading solid.
  private faceOrGround(a: ShapedPoint, b: ShapedPoint, c: ShapedPoint) {
    const shaped = (p: ShapedPoint) => p.shaped;
    if (shaped(a) && shaped(b) && shaped(c)) {
      const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
      const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (Math.abs(ny) < 0.4 * Math.hypot(nx, ny, nz)) {
        const [p, q, r] = [a, b, c].map(({ x, y, z, edge }) => ({ x, y, z, edge, face: true }));
        this.triangle(p, q, r);
        return;
      }
    }
    this.triangle(a, b, c);
  }

  private triangle(a: GroundPoint, b: GroundPoint, c: GroundPoint) {
    const x = Math.fround(a.x),
      z = Math.fround(a.z);
    const area = (Math.fround(b.x) - x) * (Math.fround(c.z) - z) - (Math.fround(b.z) - z) * (Math.fround(c.x) - x);
    if (area) this.indices.push(this.vertex(a), this.vertex(b), this.vertex(c));
  }

  // If the mapped shore cuts into a road, close only the exposed
  // shoulder down to the local waterline. Leave the free span open.
  private shoreFill(water: WaterMesh, cut: Footprint, from: GroundPoint[], to: GroundPoint[]) {
    water.crosses(cut, (poly, level) => {
      for (const k of [0, 5]) {
        const a = from[k],
          b = to[k],
          dx = b.x - a.x,
          dz = b.z - a.z;
        let lo = 1,
          hi = 0;
        for (const [x, z] of poly) {
          if (Math.abs(dx * (z - a.z) - dz * (x - a.x)) > 1e-8) continue;
          const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz));
          lo = Math.min(lo, t);
          hi = Math.max(hi, t);
        }
        if (!(hi > lo)) continue;
        const base = this.edges.length;
        for (const t of [lo, hi]) {
          const x = a.x + dx * t,
            z = a.z + dz * t;
          this.positions.push(x, Math.max(level, a.y + (b.y - a.y) * t), z, x, level, z);
          this.edges.push(100, 100);
        }
        this.indices.push(base, base + 1, base + 2, base + 1, base + 2, base + 3);
        this.banks.push([base, base + 4, level]);
      }
    });
  }

  // At a shared vertex the dry cell must attenuate the approach to
  // water exactly like its coastal neighbour, even for diagonal corners.
  private shoreLevel(water: WaterMesh, x: number, z: number, step: number) {
    if (!water.patches.size || (x % step && z % step)) return undefined;
    for (let u = Math.floor(x / step) * step; u >= x - step; u -= step) {
      for (let v = Math.floor(z / step) * step; v >= z - step; v -= step) {
        const patch = water.patches.get(u + "," + v);
        if (patch) return patch.level;
      }
    }
    return undefined;
  }

  constructor(data: WorldData, water: WaterMesh, ground: Ground) {
    const { step, cells } = data,
      span = step * cells;
    // A shoreline cell has its own triangulation. Edges fade out before it.
    const edges = new Edges(data.edges ?? [], ground, step, (x, z) => {
      let best = Infinity;
      if (!water.patches.size) return best;
      const u0 = Math.floor(x / step) * step,
        v0 = Math.floor(z / step) * step;
      const reach = Math.ceil(FADE / step);
      for (let i = -reach; i <= reach; i++)
        for (let j = -reach; j <= reach; j++) {
          const u = u0 + i * step,
            v = v0 + j * step;
          if (!water.patches.has(u + "," + v)) continue;
          const dx = Math.max(u - x, 0, x - u - step),
            dz = Math.max(v - z, 0, z - v - step);
          best = Math.min(best, Math.hypot(dx, dz));
        }
      return best;
    });
    const { grid, segments, overWater, joins, relief, fixed } = corridor(data, water, ground, edges);
    for (const key of water.patches.keys()) {
      if (!grid.has(key)) grid.set(key, { segments: [], points: [] });
    }
    const batches = new Map<string, string[]>();
    for (const key of grid.keys()) {
      const [x, z] = key.split(",").map(Number);
      const tile = Math.floor(x / span) * span + "," + Math.floor(z / span) * span;
      if (!batches.has(tile)) batches.set(tile, []);
      batches.get(tile)!.push(key);
    }
    for (const [tile, keys] of batches) {
      const offset = this.indices.length;
      for (const key of keys) {
        const [x, z] = key.split(",").map(Number);
        if (water.level(x, z) !== null) continue;
        const { segments: local, points } = grid.get(key)!;
        const near = local
          .filter((s) => !overWater.has(s))
          .map((s) => {
            const startCap = joins.has(s.a),
              endCap = joins.has(s.b);
            if (s.kind) return { ...s, startCap, endCap, from: relief.get(s.a)!, to: relief.get(s.b)! };
            if (!startCap && !endCap) return s;
            return { ...s, startCap: s.startCap || startCap, endCap: s.endCap || endCap };
          });
        const patch = water.patches.get(key);
        const first = this.indices.length,
          bankStart = this.edges.length;
        const cuts = near
          .map((s) => s.cut)
          .filter((c) => c.minX < x + step && c.minZ < z + step && c.maxX > x && c.maxZ > z);
        const emit = (poly: ShapedPoint[]) => {
          // Clipping can introduce a vertex on a long shoulder edge.
          // Its height must follow that edge, not the old DTM triangle.
          for (const p of poly) {
            if (p.index !== undefined) continue;
            const onEdge = bankAt(near, p.x, p.z, p.y, patch?.level, true);
            if (onEdge.edge !== Infinity) {
              p.y = onEdge.y;
              p.edge = onEdge.edge;
              p.terrace = onEdge.terrace;
            }
          }
          for (let j = 2; j < poly.length; j++) this.faceOrGround(poly[0], poly[j - 1], poly[j]);
        };
        const face = (poly: GroundPoint[]) => outsideRoad(poly, cuts, emit);
        points.push(x, z, x + step, z, x, z + step, x + step, z + step);
        const { triangles } = new Delaunator(points);
        if (patch && !local.length) {
          // The sidecar has already triangulated these cells on the common
          // shoreline. There are no road rails here to subdivide them again.
          for (let j = 0; j < patch.land.length; j += 3) {
            this.indices.push(this.edges.length);
            this.positions.push(patch.land[j], patch.land[j + 2], patch.land[j + 1]);
            this.edges.push(100);
          }
        } else if (patch) {
          clipBank(patch.land, points, triangles, (poly) => {
            face(poly.map(([u, v, h]) => bankAt(near, u, v, h, patch.level)));
          });
        } else {
          const h = ground(x + step / 2, z + step / 2);
          if (h !== null) {
            const vertices: GroundPoint[] = [];
            const at = (j: number) => {
              const u = points[2 * j],
                v = points[2 * j + 1];
              if (vertices[j]) return vertices[j];
              const raw = ground(u, v) ?? h;
              const wall = fixed.get(u + "," + v);
              const { y, pinned, upper } = edges.correct(u, v, raw);
              const p: ShapedPoint = pinned
                ? { x: u, z: v, y, edge: 100 }
                : bankAt(near, u, v, y, this.shoreLevel(water, u, v, step));
              // Blending towards the road must not lift ground below a foot again.
              if (p.y > upper) p.y = upper;
              p.wall = wall;
              p.shaped = pinned || Math.abs(y - raw) > 0.01;
              return (vertices[j] = p);
            };
            for (let j = 0; j < triangles.length; j += 3)
              face([at(triangles[j]), at(triangles[j + 1]), at(triangles[j + 2])]);
          }
        }
        this.cells.set(key, { offset: first, count: this.indices.length - first });
        if (patch) {
          const { walls = [] } = patch;
          for (let j = 0; j < walls.length; j += 6) {
            const base = this.edges.length;
            for (const i of [j, j + 2]) {
              this.positions.push(
                walls[i],
                walls[i === j ? j + 4 : j + 5],
                walls[i + 1],
                walls[i],
                patch.level,
                walls[i + 1],
              );
              this.edges.push(100, 100);
            }
            this.indices.push(base, base + 1, base + 2, base + 1, base + 2, base + 3);
          }
          this.banks.push([bankStart, this.edges.length, patch.level]);
        }
      }
      const [x, z] = tile.split(",").map(Number);
      this.ranges.push({ x: x + span / 2, z: z + span / 2, offset, count: this.indices.length - offset });
    }

    // Batch contiguous sections by tile for Godot. Query ranges stay local
    // to individual strips so the camera never scans a whole route.
    let tile = "",
      batch: RoadMesh["ranges"][number] | undefined;
    for (const seg of segments) {
      const { a, b, cut, from, to, kind } = seg;
      const next = Math.floor(a.x / span) + "," + Math.floor(a.z / span);
      if (!batch || tile !== next) {
        tile = next;
        batch = {
          x: (Math.floor(a.x / span) + 0.5) * span,
          z: (Math.floor(a.z / span) + 0.5) * span,
          offset: this.indices.length,
          count: 0,
        };
        this.ranges.push(batch);
      }
      const strip = (p: GroundPoint[], q: GroundPoint[], map: Map<string, Range[]>) => {
        const offset = this.indices.length;
        for (let i = 1; i < p.length; i++) {
          this.triangle(p[i - 1], q[i - 1], p[i]);
          this.triangle(p[i], q[i - 1], q[i]);
        }
        const range = { offset, count: this.indices.length - offset };
        this.strips.push(range);
        for (let x = Math.floor(cut.minX / step) * step; x <= cut.maxX; x += step) {
          for (let z = Math.floor(cut.minZ / step) * step; z <= cut.maxZ; z += step) {
            const key = x + "," + z;
            if (!map.has(key)) map.set(key, []);
            map.get(key)!.push(range);
          }
        }
      };
      const offset = this.edges.length;
      strip(from, to, this.pavement);
      if (seg.sideRoad) {
        const last = this.streetVertices.at(-1);
        if (last && last.offset + last.count === offset) last.count = this.edges.length - last.offset;
        else this.streetVertices.push({ offset, count: this.edges.length - offset });
      }
      if (kind && !overWater.has(seg)) strip(relief.get(a)!, relief.get(b)!, this.relief);
      if (!overWater.has(seg)) this.shoreFill(water, cut, kind ? relief.get(a)! : from, kind ? relief.get(b)! : to);
      batch.count = this.indices.length - batch.offset;
    }
  }

  // Once packed, collision queries use the triangles sent to Godot.
  pack(
    base: number,
    first: number,
    vertices: Float32Array,
    indices: Uint32Array,
    edges: Float32Array,
    water: Float32Array,
  ) {
    vertices.set(this.positions, 3 * base);
    edges.set(this.edges, base);
    // A wall face uses the solid, unblended shading of a dry bank.
    for (const i of this.faces) water[base + i] = -2;
    this.faces.length = 0;
    for (const i of this.terraces) water[base + i] = STREET_BANK;
    this.terraces.length = 0;
    // UV2.y between ordinary dry land (-1) and banks (<= -2). Pavement
    // rows have dedicated vertices, so this tag is constant per triangle.
    for (const { offset, count } of this.streetVertices) water.fill(STREET_PAVEMENT, base + offset, base + offset + count);
    this.streetVertices.length = 0;
    for (let i = 0; i < this.shaped.length; i++) this.shaped[i] += base;
    // Dry bank vertices carry height above local water.
    for (const [start, end, level] of this.banks) {
      for (let i = start; i < end; i++) water[base + i] = -2 - Math.max(0, this.positions[3 * i + 1] - level);
    }
    this.banks.length = 0;
    for (let i = 0; i < this.indices.length; i++) indices[first + i] = base + this.indices[i];
    for (const range of this.strips) range.offset += first;
    this.strips.length = 0;
    for (const range of this.cells.values()) range.offset += first;
    for (const range of this.ranges) range.offset += first;
    this.positions.length = this.edges.length = this.indices.length = 0;
  }

  height(
    key: string,
    x: number,
    z: number,
    v: Float32Array,
    f: Uint32Array,
    layer: "visible" | "pavement" | "terrain",
  ) {
    const hit = ({ offset, count }: Range) => {
      for (let i = offset; i < offset + count; i += 3) {
        const a = 3 * f[i],
          b = 3 * f[i + 1],
          c = 3 * f[i + 2];
        const bx = v[b] - v[a],
          bz = v[b + 2] - v[a + 2],
          cx = v[c] - v[a],
          cz = v[c + 2] - v[a + 2];
        const dx = x - v[a],
          dz = z - v[a + 2],
          det = bx * cz - bz * cx;
        if (!det) continue;
        const u = (dx * cz - dz * cx) / det,
          w = (dz * bx - dx * bz) / det;
        if (u >= -1e-6 && w >= -1e-6 && u + w <= 1.000001)
          return (1 - u - w) * v[a + 1] + u * v[b + 1] + w * v[c + 1];
      }
      return null;
    };

    let top: number | null = null;
    if (layer !== "terrain") {
      for (const range of this.pavement.get(key) ?? []) {
        const y = hit(range);
        if (y !== null && (top === null || y > top)) top = y;
      }
    }
    if (layer === "pavement") return top;
    for (const range of this.relief.get(key) ?? []) {
      const y = hit(range);
      if (y !== null && (top === null || y > top)) top = y;
    }
    if (top !== null) return top;
    const cell = this.cells.get(key);
    return cell ? hit(cell) : null;
  }
}

/** UV2.x of the centre line in surface.gdshader (object materials lie below -90). */
export const CENTRE_LINE = -108;

/**
 * The road axis as a painted line, 0.24 m wide and 4 cm above the pavement (ADR 0232). The axis is the
 * mapped centre line and fairly certain; the width around it is an estimate, which the shader marks.
 * Tunnels are left out, and so are gaps of more than 25 m between stations.
 */
export function centreLine(data: WorldData) {
  const { route, road = [] } = data;
  const positions: number[] = [], indices: number[] = [];
  let previous = -1;
  for (let i = 0; i < road.length; i++) {
    if (road[i][4] === -1) { previous = -1; continue; }
    const p = section(route, road, i);
    const base = positions.length / 3;
    for (const d of [-0.12, 0.12]) {
      const g = rail(p, d);
      positions.push(g.x, g.y + 0.04, g.z);
    }
    if (previous >= 0 && route[i][0] - route[previous][0] <= 25) {
      const a = base - 2;
      indices.push(a, base, a + 1, a + 1, base, base + 1);
    }
    previous = i;
  }
  const n = positions.length / 3;
  const surface = new Float32Array(2 * n);
  for (let k = 0; k < n; k++) { surface[2 * k] = CENTRE_LINE; surface[2 * k + 1] = 1.25; }
  return { positions: new Float32Array(positions), slopes: new Float32Array(2 * n), surface, indices: Uint32Array.from(indices) };
}
