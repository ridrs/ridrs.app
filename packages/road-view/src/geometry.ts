// SPDX-License-Identifier: AGPL-3.0-or-later

import { EARTH_RADIUS, type Track } from '@ridrs/ride';
import { lineOf } from './line.ts';

/**
 * The road and its surroundings in metres, in a local frame around an origin on the route: x to
 * the east, y up (above the origin's elevation), z to the south, so that a camera looking north
 * looks along -z as Godot's does. Kept near the rider so 32-bit floats stay precise on a long route.
 */
export interface Origin {
  readonly latitude: number;
  readonly longitude: number;
  readonly elevation: number;
}

export type Vec3 = readonly [number, number, number];

/** The road's numbers (plans/routen-mit-videos.md, section 6). */
export const ROAD = Object.freeze({
  /** m, edge to edge. */
  width: 6,
  /** m from the edge to the outer side of its line. */
  edgeLineInset: 0.25,
  /** m, width of a line. */
  lineWidth: 0.15,
  /** m: a dash of the centre line, and the gap after it. */
  dash: 6,
  gap: 6,
  /** m of ground on either side of the road, falling away from it to the plain. */
  ground: 30,
  /** m the slope beside a road above the plain runs out for each m it falls: the road runs on a ridge. */
  bankRun: 1.5,
  /** m of the plain under the road around the rider, either way: as far as the fog lets one see. */
  plain: 6000,
  /** m the plain lies below the lowest point of the road around the rider. */
  plainBelow: 2,
  /** m the ground lies below the road, so the road never sinks into it. */
  groundBelow: 0.05,
  /** m the lines lie above the road. */
  lineAbove: 0.01,
  /** m between two km posts. */
  postEvery: 1000,
  /** m the eye is above the road. */
  eyeHeight: 1.6,
  /** m the eye rides right of the road's centre: 1.2 m in from its right edge, a cyclist's line inside the edge line. */
  riderSide: 1.8,
  /** m ahead of the eye the camera looks at, every 5 m, averaged so curves turn the view softly. */
  lookAhead: [20, 25, 30, 35, 40, 45, 50, 55, 60, 65] as readonly number[],
  /** m above the road at the points the camera looks at. */
  lookHeight: 1.2,
  /** m between two cross sections of the road, on the route's grid from its start. */
  step: 2,
  /** °/m the line turns beyond which a cross section is kept every metre instead. */
  curve: 0.25,
  /** m of road drawn behind the rider and ahead. */
  behind: 60,
  ahead: 1500,
  /** m the rider may move before the road is built anew around them. */
  rebuildAfter: 300,
  /** m of the next road built ahead in a frame, so that no frame builds the whole road. */
  slice: 150,
});

export const COLOURS = Object.freeze({
  asphalt: [0.33, 0.35, 0.38] as Vec3,
  line: [0.93, 0.93, 0.9] as Vec3,
  ground: [0.42, 0.6, 0.3] as Vec3,
  plain: [0.38, 0.55, 0.28] as Vec3,
  post: [0.95, 0.95, 0.95] as Vec3,
  postTop: [0.8, 0.15, 0.12] as Vec3,
  /** A tunnel's portal and a bridge's deck and piers. */
  concrete: [0.64, 0.63, 0.6] as Vec3,
  /** A tunnel's walls and vault inside, in its half-light. */
  tunnel: [0.3, 0.3, 0.29] as Vec3,
  railing: [0.72, 0.74, 0.76] as Vec3,
  /** Where sky and fog meet the ground. */
  horizon: [0.8, 0.88, 0.94] as Vec3,
  zenith: [0.35, 0.6, 0.86] as Vec3,
});

const PER_DEGREE = (Math.PI / 180) * EARTH_RADIUS;

/**
 * A route's tunnels and bridges in m of the route (ADR 0163): from its terrain file. Without one
 * the road knows of neither.
 */
export interface Structures {
  readonly tunnels: readonly (readonly [number, number])[];
  readonly bridges: readonly (readonly [number, number])[];
}

export const NO_STRUCTURES: Structures = Object.freeze({ tunnels: [], bridges: [] });

/** The measures of tunnels and bridges, in m. */
export const STRUCTURE = Object.freeze({
  /** A tunnel's tube: wall to wall, the walls' height, the vault's rise above them. */
  tubeWidth: 9,
  wallHeight: 4.6,
  vaultRise: 1.6,
  /** Pieces of the vault from wall to wall. */
  vaultSteps: 8,
  /** m the tube's walls reach below the road, so no gap shows at their foot. */
  wallFoot: 0.5,
  /** In the tube: asphalt beyond the road's edge, then a kerb up to the wall, this high (as in the Ötztal's tunnels). */
  shoulder: 0.5,
  kerb: 0.2,
  /** The width of the portal's face around the tube's mouth. */
  portal: 2.5,
  /** A bridge: its deck under the road, its railings' rails (height of their middle, thickness) and posts. */
  deck: 1.2,
  railAt: [0.5, 1.0] as readonly number[],
  rail: 0.1,
  railOut: 0.25,
  postEvery: 2.5,
  post: 0.08,
  /** Piers every so many m of the route, their size across and along, how far down they reach. */
  pierEvery: 40,
  pierWidth: 2.4,
  pierLength: 1.4,
  pierDepth: 80,
  /** No pier nearer than this to a bridge's end: the abutment. */
  pierFromEnd: 10,
});

/** Where a place lies in the frame of `origin` (equirectangular: enough for a few km around it). */
export function toLocal(
  origin: Origin,
  latitude: number,
  longitude: number,
  elevation: number,
): Vec3 {
  const east =
    (longitude - origin.longitude) * PER_DEGREE * Math.cos((origin.latitude * Math.PI) / 180);
  const north = (latitude - origin.latitude) * PER_DEGREE;
  return [east, elevation - origin.elevation, -north];
}

/** The road's line at `distance` in the frame of `origin`: the GPX smoothed (ADR 0160). */
export function pointAt(track: Track, origin: Origin, distance: number): Vec3 {
  const place = lineOf(track).at(distance);
  return toLocal(origin, place.latitude, place.longitude, place.elevation);
}

/** A cross section of the road: its centre, its distance on the route and the unit vector to the right. */
export interface Section {
  readonly distance: number;
  readonly centre: Vec3;
  readonly right: Vec3;
}

/** The cross section at `distance`: its right vector horizontal, across the line's direction there. */
export function sectionAt(track: Track, origin: Origin, distance: number): Section {
  const [east, north] = lineOf(track).heading(distance);
  // Forward is (east, -north) in x and z; turned a quarter to the right, seen from above: (north, east).
  return { distance, centre: pointAt(track, origin, distance), right: [north, 0, east] };
}

/**
 * Cross sections from `from` to `to`, within the route, on the route's grid (ADR 0160): at every
 * `ROAD.step` m from its start, and every metre where the line turns more than `ROAD.curve`°/m;
 * at its end too. Which distances get one depends only on the route, so a road built anew from
 * elsewhere has the same cross sections where it reaches.
 */
export function sections(track: Track, origin: Origin, from: number, to: number): Section[] {
  const line = lineOf(track);
  const start = Math.max(0, from);
  const end = Math.min(track.length, to);
  const distances: number[] = [];
  for (let k = Math.ceil(start); k <= end; k += 1) {
    if (k % ROAD.step === 0 || line.turn(k) > ROAD.curve) distances.push(k);
  }
  if (end === track.length && distances.at(-1) !== end && end >= start) distances.push(end);
  return distances.map((distance) => sectionAt(track, origin, distance));
}

/**
 * Triangles with a colour per vertex: 3 numbers each in `positions`, `colours` and `rights`, one
 * in `grounds`. A vertex with a `grounds` of 0 lies where `positions` says. One of -1 or 1 is the
 * outer edge of the ground on that side of the road and 2 lies on the plain: Godot's road shader places
 * those at the plain's height of the frame (`groundAt`), so the plain follows the rider without
 * building the road anew.
 */
export interface Mesh {
  readonly positions: Float32Array;
  readonly colours: Float32Array;
  /** The road's right vector at the vertex's cross section. */
  readonly rights: Float32Array;
  readonly grounds: Float32Array;
  /** How many vertices. */
  readonly count: number;
}

const NONE: Vec3 = [0, 0, 0];

class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly colours: number[] = [];
  private readonly rights: number[] = [];
  private readonly grounds: number[] = [];

  /** A quad from four corners in order around it, as two triangles; each corner's right and ground. */
  quad(
    corners: readonly [Vec3, Vec3, Vec3, Vec3],
    colour: Vec3,
    rights: readonly [Vec3, Vec3, Vec3, Vec3] = [NONE, NONE, NONE, NONE],
    grounds: readonly [number, number, number, number] = [0, 0, 0, 0],
  ): void {
    for (const i of [0, 1, 2, 0, 2, 3] as const) {
      this.positions.push(...corners[i]);
      this.colours.push(...colour);
      this.rights.push(...rights[i]);
      this.grounds.push(grounds[i]);
    }
  }

  build(): Mesh {
    return {
      positions: new Float32Array(this.positions),
      colours: new Float32Array(this.colours),
      rights: new Float32Array(this.rights),
      grounds: new Float32Array(this.grounds),
      count: this.positions.length / 3,
    };
  }
}

const across = (section: Section, offset: number, above: number): Vec3 => [
  section.centre[0] + section.right[0] * offset,
  section.centre[1] + above,
  section.centre[2] + section.right[2] * offset,
];

/** A band between the offsets `left` and `right` (m, negative to the left) from section to section. */
function band(
  mesh: MeshBuilder,
  all: readonly Section[],
  left: number,
  right: number,
  above: number,
  colour: Vec3,
) {
  for (let i = 0; i + 1 < all.length; i += 1) {
    const a = all[i] as Section;
    const b = all[i + 1] as Section;
    mesh.quad(
      [
        across(a, left, above),
        across(a, right, above),
        across(b, right, above),
        across(b, left, above),
      ],
      colour,
    );
  }
}

/** The centre line's dashes: `ROAD.dash` m of line, `ROAD.gap` m without, counted from the route's start. */
function dashes(mesh: MeshBuilder, all: readonly Section[]) {
  const half = ROAD.lineWidth / 2;
  const period = ROAD.dash + ROAD.gap;
  for (let i = 0; i + 1 < all.length; i += 1) {
    const a = all[i] as Section;
    const b = all[i + 1] as Section;
    if (((a.distance + b.distance) / 2) % period < ROAD.dash) {
      mesh.quad(
        [
          across(a, -half, ROAD.lineAbove),
          across(a, half, ROAD.lineAbove),
          across(b, half, ROAD.lineAbove),
          across(b, -half, ROAD.lineAbove),
        ],
        COLOURS.line,
      );
    }
  }
}

/** A km post on the right of the road: a white post with a red top, facing the rider. */
function post(mesh: MeshBuilder, section: Section) {
  const side = ROAD.width / 2 + 1;
  const half = 0.15;
  const base = across(section, side, 0);
  const corner = (offset: number, height: number): Vec3 => [
    base[0] + section.right[0] * offset,
    base[1] + height,
    base[2] + section.right[2] * offset,
  ];
  mesh.quad(
    [corner(-half, 0), corner(half, 0), corner(half, 0.8), corner(-half, 0.8)],
    COLOURS.post,
  );
  mesh.quad(
    [corner(-half, 0.8), corner(half, 0.8), corner(half, 1), corner(-half, 1)],
    COLOURS.postTop,
  );
}

/** The distances of the km posts between `from` and `to`: every `ROAD.postEvery` m, not at the start. */
export function postsBetween(from: number, to: number): number[] {
  const posts: number[] = [];
  for (
    let d = Math.max(ROAD.postEvery, Math.ceil(from / ROAD.postEvery) * ROAD.postEvery);
    d <= to;
    d += ROAD.postEvery
  ) {
    posts.push(d);
  }
  return posts;
}

/**
 * Where a vertex of the ground lies once the plain is at the height `plain` (Godot's road shader, road.gdshader,
 * does the same). The outer edge of the ground on a side (`ground` -1 left, 1 right)
 * lies on the plain, `ROAD.ground` m out from the road's edge and `ROAD.bankRun` m more for every
 * m the road is above the plain, so a road high above it runs on a ridge rather than in the air.
 */
export function groundAt(position: Vec3, right: Vec3, ground: number, plain: number): Vec3 {
  if (ground === 0) return position;
  if (ground === 2) return [position[0], plain, position[2]];
  const height = Math.max(0, position[1] + ROAD.groundBelow - plain);
  const out = ground * (ROAD.ground + height * ROAD.bankRun);
  return [position[0] + right[0] * out, plain, position[2] + right[2] * out];
}

/** The ground on one side of the road (`side` -1 left, 1 right), from its edge down to the plain. */
function bank(mesh: MeshBuilder, all: readonly Section[], side: -1 | 1) {
  const edge = side * (ROAD.width / 2);
  for (let i = 0; i + 1 < all.length; i += 1) {
    const a = all[i] as Section;
    const b = all[i + 1] as Section;
    const inA = across(a, edge, -ROAD.groundBelow);
    const inB = across(b, edge, -ROAD.groundBelow);
    mesh.quad(
      [inA, inA, inB, inB],
      COLOURS.ground,
      [a.right, a.right, b.right, b.right],
      [0, side, side, 0],
    );
  }
}

/** The plain: a square of `2 × ROAD.plain` m around the frame's origin, at the plain's height. */
export function plainMesh(): Mesh {
  const mesh = new MeshBuilder();
  const r = ROAD.plain;
  mesh.quad(
    [
      [-r, 0, -r],
      [r, 0, -r],
      [r, 0, r],
      [-r, 0, r],
    ],
    COLOURS.plain,
    undefined,
    [2, 2, 2, 2],
  );
  return mesh.build();
}

/** The road along consecutive cross sections: the ground either side, asphalt, edge and centre lines, tunnels and bridges. */
function road(mesh: MeshBuilder, all: readonly Section[], structures: Structures = NO_STRUCTURES) {
  const edge = ROAD.width / 2;
  bank(mesh, all, -1);
  bank(mesh, all, 1);
  band(mesh, all, -edge, edge, 0, COLOURS.asphalt);
  const inner = edge - ROAD.edgeLineInset;
  band(mesh, all, -inner - ROAD.lineWidth, -inner, ROAD.lineAbove, COLOURS.line);
  band(mesh, all, inner, inner + ROAD.lineWidth, ROAD.lineAbove, COLOURS.line);
  dashes(mesh, all);
  if (structures.tunnels.length > 0) tunnels(mesh, all, structures.tunnels);
  if (structures.bridges.length > 0) bridges(mesh, all, structures.bridges);
}

const within = (stretches: Structures['tunnels'], distance: number) =>
  stretches.some(([from, to]) => distance >= from && distance <= to);

/** A point of a cross section: `offset` m to the right of its centre, `height` m above it. */
const at = (section: Section, offset: number, height: number): Vec3 =>
  across(section, offset, height);

/** The tube's profile, from the left wall's foot over the vault to the right wall's foot, with each point's outward normal (across, up). */
function tubeProfile(): { point: [number, number]; out: [number, number] }[] {
  const w = STRUCTURE.tubeWidth / 2;
  const h = STRUCTURE.wallHeight;
  const rise = STRUCTURE.vaultRise;
  const out: { point: [number, number]; out: [number, number] }[] = [
    { point: [-w, -STRUCTURE.wallFoot], out: [-1, 0] },
  ];
  for (let i = 0; i <= STRUCTURE.vaultSteps; i += 1) {
    const angle = Math.PI - (Math.PI * i) / STRUCTURE.vaultSteps;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const n = Math.hypot(x / w, y / rise) || 1;
    out.push({ point: [w * x, h + rise * y], out: [x / w / n, y / rise / n] });
  }
  out.push({ point: [w, -STRUCTURE.wallFoot], out: [1, 0] });
  return out;
}

const TUBE = tubeProfile();

/** The tubes of the tunnels over the road with a shoulder and a kerb along each wall, and a portal of concrete around each mouth. */
function tunnels(mesh: MeshBuilder, all: readonly Section[], stretches: Structures['tunnels']) {
  for (let i = 0; i + 1 < all.length; i += 1) {
    const a = all[i] as Section;
    const b = all[i + 1] as Section;
    if (within(stretches, (a.distance + b.distance) / 2)) {
      // Beside the road up to the wall a shoulder and a kerb: no gap to the valley under the tube.
      const w = STRUCTURE.tubeWidth / 2;
      const edge = ROAD.width / 2;
      const kerbAt = edge + STRUCTURE.shoulder;
      const g = -ROAD.groundBelow;
      const k = STRUCTURE.kerb;
      for (const side of [-1, 1]) {
        const [x0, x1, x2] = [side * edge, side * kerbAt, side * w];
        mesh.quad([at(a, x0, g), at(a, x1, g), at(b, x1, g), at(b, x0, g)], COLOURS.asphalt);
        mesh.quad([at(a, x1, g), at(a, x1, k), at(b, x1, k), at(b, x1, g)], COLOURS.concrete);
        mesh.quad([at(a, x1, k), at(a, x2, k), at(b, x2, k), at(b, x1, k)], COLOURS.concrete);
      }
      for (let k = 0; k + 1 < TUBE.length; k += 1) {
        const [p, q] = [
          (TUBE[k] as (typeof TUBE)[0]).point,
          (TUBE[k + 1] as (typeof TUBE)[0]).point,
        ];
        mesh.quad(
          [at(a, p[0], p[1]), at(a, q[0], q[1]), at(b, q[0], q[1]), at(b, p[0], p[1])],
          COLOURS.tunnel,
        );
      }
    }
    for (const [from, to] of stretches) {
      if (a.distance < from && b.distance >= from) portal(mesh, b);
      if (a.distance <= to && b.distance > to) portal(mesh, a);
    }
  }
}

/** A portal's face in the plane of a cross section: from the tube's profile out by `STRUCTURE.portal` m. */
function portal(mesh: MeshBuilder, section: Section) {
  const wide = STRUCTURE.portal;
  for (let k = 0; k + 1 < TUBE.length; k += 1) {
    const p = TUBE[k] as (typeof TUBE)[0];
    const q = TUBE[k + 1] as (typeof TUBE)[0];
    // The feet go straight out to the side; the rest outward along the profile's normal.
    const outer = (v: (typeof TUBE)[0]) =>
      at(section, v.point[0] + v.out[0] * wide, v.point[1] + v.out[1] * wide);
    mesh.quad(
      [
        at(section, p.point[0], p.point[1]),
        at(section, q.point[0], q.point[1]),
        outer(q),
        outer(p),
      ],
      COLOURS.concrete,
    );
  }
}

/** The bridges: a deck under the road, railings either side, piers down into the valley. */
function bridges(mesh: MeshBuilder, all: readonly Section[], stretches: Structures['bridges']) {
  const edge = ROAD.width / 2;
  const rail = edge + STRUCTURE.railOut;
  for (let i = 0; i + 1 < all.length; i += 1) {
    const a = all[i] as Section;
    const b = all[i + 1] as Section;
    const middle = (a.distance + b.distance) / 2;
    if (!within(stretches, middle)) continue;
    const below = -STRUCTURE.deck;
    for (const side of [-1, 1]) {
      const x = side * (rail + STRUCTURE.post);
      // The deck's side, from the road's edge out under the railing and down.
      mesh.quad(
        [
          at(a, side * edge, -ROAD.groundBelow),
          at(a, x, -ROAD.groundBelow),
          at(b, x, -ROAD.groundBelow),
          at(b, side * edge, -ROAD.groundBelow),
        ],
        COLOURS.concrete,
      );
      mesh.quad(
        [
          at(a, x, -ROAD.groundBelow),
          at(a, x, below),
          at(b, x, below),
          at(b, x, -ROAD.groundBelow),
        ],
        COLOURS.concrete,
      );
      for (const height of STRUCTURE.railAt) {
        const lo = height - STRUCTURE.rail / 2;
        const hi = height + STRUCTURE.rail / 2;
        mesh.quad(
          [
            at(a, side * rail, lo),
            at(a, side * rail, hi),
            at(b, side * rail, hi),
            at(b, side * rail, lo),
          ],
          COLOURS.railing,
        );
      }
    }
    const left = -(rail + STRUCTURE.post);
    mesh.quad(
      [at(a, left, below), at(a, -left, below), at(b, -left, below), at(b, left, below)],
      COLOURS.concrete,
    );
    // A post where the route passes a multiple of `STRUCTURE.postEvery`, a pier where it passes one of `STRUCTURE.pierEvery`.
    const passes = (every: number) =>
      Math.floor(b.distance / every) > Math.floor(a.distance / every);
    if (passes(STRUCTURE.postEvery)) {
      const top = Math.max(...STRUCTURE.railAt) + STRUCTURE.rail / 2;
      for (const side of [-1, 1]) {
        const x = side * rail;
        const ahead = (y: number) => along(a, x, y, STRUCTURE.post);
        mesh.quad([at(a, x, 0), at(a, x, top), ahead(top), ahead(0)], COLOURS.railing);
      }
    }
    if (
      passes(STRUCTURE.pierEvery) &&
      stretches.some(
        ([from, to]) =>
          middle - from >= STRUCTURE.pierFromEnd && to - middle >= STRUCTURE.pierFromEnd,
      )
    ) {
      pier(mesh, a);
    }
  }
}

/** A point of a cross section, `forward` m on along the road. Forward is the right vector turned a quarter to the left, seen from above. */
function along(section: Section, offset: number, height: number, forward: number): Vec3 {
  const p = at(section, offset, height);
  return [p[0] + section.right[2] * forward, p[1], p[2] - section.right[0] * forward];
}

/** A pier under a cross section: a box from the deck down `STRUCTURE.pierDepth` m. */
function pier(mesh: MeshBuilder, section: Section) {
  const w = STRUCTURE.pierWidth / 2;
  const l = STRUCTURE.pierLength / 2;
  const top = -STRUCTURE.deck;
  const bottom = top - STRUCTURE.pierDepth;
  const corner = (x: number, z: number, y: number): Vec3 => along(section, x, y, z);
  const ring: [number, number][] = [
    [-w, -l],
    [w, -l],
    [w, l],
    [-w, l],
  ];
  for (let k = 0; k < 4; k += 1) {
    const [x0, z0] = ring[k] as [number, number];
    const [x1, z1] = ring[(k + 1) % 4] as [number, number];
    mesh.quad(
      [corner(x0, z0, top), corner(x1, z1, top), corner(x1, z1, bottom), corner(x0, z0, bottom)],
      COLOURS.concrete,
    );
  }
}

/**
 * The road from `from` to `to` m in the frame of `origin`: the ground falling away on either side
 * to the plain, asphalt, edge and centre lines, km posts. The plain is `plainMesh`.
 */
export function roadMesh(
  track: Track,
  origin: Origin,
  from: number,
  to: number,
  structures: Structures = NO_STRUCTURES,
): Mesh {
  const mesh = new MeshBuilder();
  road(mesh, sections(track, origin, from, to), structures);
  for (const d of postsBetween(Math.max(0, from), Math.min(track.length, to))) {
    post(mesh, sectionAt(track, origin, d));
  }
  return mesh.build();
}

/**
 * The plain's height in the frame of `origin` for the rider at `distance`: `ROAD.plainBelow` m
 * below the lowest point of the road drawn around them, from `ROAD.behind` m behind to the
 * farthest road ahead. It moves with the rider without a jump.
 */
export function plainAt(track: Track, origin: Origin, distance: number): number {
  const line = lineOf(track);
  const from = Math.max(0, Math.min(track.length, distance - ROAD.behind));
  const to = Math.max(from, Math.min(track.length, distance + ROAD.ahead + ROAD.rebuildAfter));
  let lowest = Math.min(line.at(from).elevation, line.at(to).elevation);
  for (let k = Math.ceil(from); k <= to; k += 1)
    lowest = Math.min(lowest, line.sample(k).elevation);
  return lowest - origin.elevation - ROAD.plainBelow;
}

/** Where the camera is and where it looks, in the frame of `origin`. */
export interface Camera {
  readonly eye: Vec3;
  readonly target: Vec3;
}

/**
 * The camera of the rider at `distance`: `ROAD.eyeHeight` m above the road and `ROAD.riderSide` m
 * right of its centre (a cyclist's line), looking at the mean of the points as far right of the
 * line `ROAD.lookAhead` m ahead (`ROAD.lookHeight` m above them), so it looks along its own side
 * of the road. On the smoothed line it turns and tilts without a jerk. At the route's end it
 * looks on along the line's last direction, level.
 */
export function cameraAt(track: Track, origin: Origin, distance: number): Camera {
  const line = lineOf(track);
  const beside = (d: number): Vec3 => {
    const at = pointAt(track, origin, d);
    const [east, north] = line.heading(d);
    // Right of the way forward (east, -north) in x and z, seen from above: (north, east).
    return [at[0] + north * ROAD.riderSide, at[1], at[2] + east * ROAD.riderSide];
  };
  const at = beside(distance);
  const eye: Vec3 = [at[0], at[1] + ROAD.eyeHeight, at[2]];
  const end = beside(track.length);
  const [east, north] = line.heading(track.length);
  const ahead = ROAD.lookAhead.map((m) => {
    const d = distance + m;
    if (d <= track.length) return beside(d);
    // Beyond the end the route goes on straight and level.
    const over = d - track.length;
    return [end[0] + east * over, end[1], end[2] - north * over] as Vec3;
  });
  const mean = (k: 0 | 1 | 2) => ahead.reduce((sum, p) => sum + p[k], 0) / ahead.length;
  return { eye, target: [mean(0), mean(1) + ROAD.lookHeight, mean(2)] };
}

/** A 4×4 matrix in column-major order, as WebGL takes it. */
export type Mat4 = Float32Array;

/** The perspective projection: vertical field of view in radians, width over height, near and far planes. */
export function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2);
  const range = 1 / (near - far);
  // biome-ignore format: a matrix reads best in rows.
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (near + far) * range, -1,
    0, 0, 2 * near * far * range, 0,
  ]);
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

/** The view matrix of a camera at `eye` looking at `target`, y up. */
export function lookAt(eye: Vec3, target: Vec3): Mat4 {
  const z = unit(sub(eye, target));
  const x = unit(cross([0, 1, 0], z));
  const y = cross(z, x);
  // biome-ignore format: a matrix reads best in rows.
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
  ]);
}

/** `a · b` of two column-major matrices. */
export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1)
        sum += (a[k * 4 + row] as number) * (b[column * 4 + k] as number);
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

/** Where a point lands on the screen: x and y from -1 to 1, and its depth; none behind the camera. */
export function project(matrix: Mat4, point: Vec3): Vec3 | undefined {
  const [x, y, z] = point;
  const m = (i: number) => matrix[i] as number;
  const w = m(3) * x + m(7) * y + m(11) * z + m(15);
  if (w <= 0) return undefined;
  return [
    (m(0) * x + m(4) * y + m(8) * z + m(12)) / w,
    (m(1) * x + m(5) * y + m(9) * z + m(13)) / w,
    (m(2) * x + m(6) * y + m(10) * z + m(14)) / w,
  ];
}

/** A road built for the rider from `at` m on: valid until they moved `ROAD.rebuildAfter` m. */
interface BuiltRoad {
  readonly at: number;
  readonly origin: Origin;
  /** m of the route the road reaches from and to. */
  readonly from: number;
  readonly to: number;
  readonly mesh: Mesh;
}

/**
 * The road for the rider from `at` m on, built a slice at a time: from `ROAD.behind` m behind to
 * `ROAD.ahead + ROAD.rebuildAfter` m ahead, its ends on the route's grid.
 */
class RoadBuilder {
  readonly origin: Origin;
  readonly from: number;
  readonly to: number;
  private readonly mesh = new MeshBuilder();
  private cursor: number;
  private last: Section | undefined;
  private result: Mesh | undefined;

  constructor(
    private readonly track: Track,
    readonly at: number,
    private readonly structures: Structures = NO_STRUCTURES,
  ) {
    const place = lineOf(track).at(Math.max(0, Math.min(track.length, at)));
    this.origin = {
      latitude: place.latitude,
      longitude: place.longitude,
      elevation: place.elevation,
    };
    const grid = ROAD.step;
    this.from = Math.max(0, Math.floor((at - ROAD.behind) / grid) * grid);
    this.to = Math.min(
      track.length,
      Math.ceil((at + ROAD.ahead + ROAD.rebuildAfter) / grid) * grid,
    );
    this.cursor = this.from;
  }

  get done(): boolean {
    return this.result !== undefined;
  }

  /** Builds up to `metres` m more of the road; returns how many it built. */
  work(metres: number): number {
    if (this.result) return 0;
    const start = this.cursor;
    const end = Math.min(this.to, start + metres);
    const fresh = sections(this.track, this.origin, start, end).filter(
      ({ distance }) => this.last === undefined || distance > this.last.distance,
    );
    road(this.mesh, this.last ? [this.last, ...fresh] : fresh, this.structures);
    this.last = fresh.at(-1) ?? this.last;
    for (const d of postsBetween(start, end)) {
      if (d > start || start === this.from) post(this.mesh, sectionAt(this.track, this.origin, d));
    }
    this.cursor = end;
    if (end >= this.to) this.result = this.mesh.build();
    return end - start;
  }

  /** The road built in full, and how many m of it this call built. */
  finish(): { readonly road: BuiltRoad; readonly built: number } {
    const built = this.work(Number.POSITIVE_INFINITY);
    const road = {
      at: this.at,
      origin: this.origin,
      from: this.from,
      to: this.to,
      mesh: this.result as Mesh,
    };
    return { road, built };
  }
}

/**
 * What the road view keeps around the rider: the road from `ROAD.behind` m behind to `ROAD.ahead`
 * m ahead, in a frame whose origin is where it was built. Once the rider moved `ROAD.rebuildAfter`
 * m from there it changes to the next road, which it builds ahead meanwhile, `ROAD.slice` m a
 * frame; only where the rider jumped, or went back behind its start, is a road built at once.
 */
export class RoadWindow {
  private current: BuiltRoad | undefined;
  private next: RoadBuilder | undefined;

  constructor(
    private readonly track: Track,
    private readonly structures: Structures = NO_STRUCTURES,
  ) {}

  /**
   * The road for `distance`: whether it changed to another road for it, how many m of road this
   * call built, and the m of the route it reaches from and to.
   */
  at(distance: number): {
    readonly origin: Origin;
    readonly mesh: Mesh;
    readonly rebuilt: boolean;
    readonly built: number;
    readonly from: number;
    readonly to: number;
  } {
    const valid = (road: { readonly at: number } | undefined) =>
      road !== undefined && distance >= road.at && distance - road.at < ROAD.rebuildAfter;
    let built = 0;
    let rebuilt = false;
    if (!valid(this.current)) {
      const builder =
        this.next && valid(this.next)
          ? this.next
          : new RoadBuilder(this.track, distance, this.structures);
      const finished = builder.finish();
      this.current = finished.road;
      built += finished.built;
      this.next = undefined;
      rebuilt = true;
    }
    const current = this.current as BuiltRoad;
    const nextAt = current.at + ROAD.rebuildAfter;
    if (nextAt < this.track.length && this.next?.at !== nextAt) {
      this.next = new RoadBuilder(this.track, nextAt, this.structures);
    }
    if (!rebuilt && this.next && !this.next.done) built += this.next.work(ROAD.slice);
    return {
      origin: current.origin,
      mesh: current.mesh,
      rebuilt,
      built,
      from: current.from,
      to: current.to,
    };
  }
}
