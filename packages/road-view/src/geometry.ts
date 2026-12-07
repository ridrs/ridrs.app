// SPDX-License-Identifier: AGPL-3.0-or-later

import { EARTH_RADIUS, placeAt, type Track } from '@ridrs/ride';

/**
 * The road and its surroundings in metres, in a local frame around an origin on the route: x to
 * the east, y up (above the origin's elevation), z to the south, so that a camera looking north
 * looks along -z as WebGL's does. Kept near the rider so 32-bit floats stay precise on a long route.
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
  /** m ahead of the eye the camera looks at, averaged so curves turn the view softly. */
  lookAhead: [20, 35, 50, 65] as readonly number[],
  /** m above the road at the points the camera looks at. */
  lookHeight: 1.2,
  /** m between two cross sections of the road. */
  step: 2,
  /** m of road drawn behind the rider and ahead. */
  behind: 60,
  ahead: 1500,
  /** m the rider may move before the road is built anew around them. */
  rebuildAfter: 300,
});

export const COLOURS = Object.freeze({
  asphalt: [0.33, 0.35, 0.38] as Vec3,
  line: [0.93, 0.93, 0.9] as Vec3,
  ground: [0.42, 0.6, 0.3] as Vec3,
  plain: [0.38, 0.55, 0.28] as Vec3,
  post: [0.95, 0.95, 0.95] as Vec3,
  postTop: [0.8, 0.15, 0.12] as Vec3,
  /** Where sky and fog meet the ground. */
  horizon: [0.8, 0.88, 0.94] as Vec3,
  zenith: [0.35, 0.6, 0.86] as Vec3,
});

const PER_DEGREE = (Math.PI / 180) * EARTH_RADIUS;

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

/** The route's place at `distance` in the frame of `origin`. */
export function pointAt(track: Track, origin: Origin, distance: number): Vec3 {
  const place = placeAt(track, distance);
  return toLocal(origin, place.latitude, place.longitude, place.elevation);
}

/** A cross section of the road: its centre, its distance on the route and the unit vector to the right. */
export interface Section {
  readonly distance: number;
  readonly centre: Vec3;
  readonly right: Vec3;
}

/**
 * Cross sections every `ROAD.step` m from `from` to `to`, within the route. The right vector is
 * horizontal, across the direction from the section before to the one after.
 */
export function sections(track: Track, origin: Origin, from: number, to: number): Section[] {
  const start = Math.max(0, from);
  const end = Math.min(track.length, to);
  const distances: number[] = [];
  for (let d = start; d < end; d += ROAD.step) distances.push(d);
  distances.push(end);
  const centres = distances.map((d) => pointAt(track, origin, d));
  return centres.map((centre, i) => {
    const a = centres[Math.max(0, i - 1)] as Vec3;
    const b = centres[Math.min(centres.length - 1, i + 1)] as Vec3;
    let dx = b[0] - a[0];
    let dz = b[2] - a[2];
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) {
      dx = 0;
      dz = -1;
    } else {
      dx /= length;
      dz /= length;
    }
    // Forward (dx, dz) turned a quarter to the right, seen from above with y up: (-dz, dx).
    return { distance: distances[i] as number, centre, right: [-dz, 0, dx] as Vec3 };
  });
}

/** Triangles with a colour per vertex: 3 numbers each in `positions` and `colours`. */
export interface Mesh {
  readonly positions: Float32Array;
  readonly colours: Float32Array;
  /** How many vertices. */
  readonly count: number;
}

class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly colours: number[] = [];

  /** A quad from four corners in order around it, as two triangles. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, colour: Vec3): void {
    for (const corner of [a, b, c, a, c, d]) {
      this.positions.push(...corner);
      this.colours.push(...colour);
    }
  }

  build(): Mesh {
    return {
      positions: new Float32Array(this.positions),
      colours: new Float32Array(this.colours),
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
      across(a, left, above),
      across(a, right, above),
      across(b, right, above),
      across(b, left, above),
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
        across(a, -half, ROAD.lineAbove),
        across(a, half, ROAD.lineAbove),
        across(b, half, ROAD.lineAbove),
        across(b, -half, ROAD.lineAbove),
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
  mesh.quad(corner(-half, 0), corner(half, 0), corner(half, 0.8), corner(-half, 0.8), COLOURS.post);
  mesh.quad(
    corner(-half, 0.8),
    corner(half, 0.8),
    corner(half, 1),
    corner(-half, 1),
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
 * The ground on one side of the road (`side` -1 left, 1 right): from the road's edge it falls to
 * the plain over `ROAD.ground` m and `ROAD.bankRun` m more for every m the road is above the
 * plain, so a road high above it runs on a ridge rather than in the air.
 */
function bank(mesh: MeshBuilder, all: readonly Section[], side: -1 | 1, plain: number) {
  const edge = ROAD.width / 2;
  const outer = (section: Section): Vec3 => {
    const height = Math.max(0, section.centre[1] - plain);
    const [x, , z] = across(section, side * (edge + ROAD.ground + height * ROAD.bankRun), 0);
    return [x, plain, z];
  };
  for (let i = 0; i + 1 < all.length; i += 1) {
    const a = all[i] as Section;
    const b = all[i + 1] as Section;
    const corners: [Vec3, Vec3, Vec3, Vec3] = [
      across(a, side * edge, -ROAD.groundBelow),
      outer(a),
      outer(b),
      across(b, side * edge, -ROAD.groundBelow),
    ];
    mesh.quad(...corners, COLOURS.ground);
  }
}

/** The plain under the road: a square of `2 × ROAD.plain` m around the origin at the height `y`. */
function plainAt(mesh: MeshBuilder, y: number) {
  const r = ROAD.plain;
  mesh.quad([-r, y, -r], [r, y, -r], [r, y, r], [-r, y, r], COLOURS.plain);
}

/**
 * The road from `from` to `to` m in the frame of `origin`: a plain below its lowest point, the
 * ground falling away on either side, asphalt, edge and centre lines, km posts.
 */
export function roadMesh(track: Track, origin: Origin, from: number, to: number): Mesh {
  const all = sections(track, origin, from, to);
  const mesh = new MeshBuilder();
  const edge = ROAD.width / 2;
  const plain = Math.min(...all.map((section) => section.centre[1])) - ROAD.plainBelow;
  plainAt(mesh, plain);
  bank(mesh, all, -1, plain);
  bank(mesh, all, 1, plain);
  band(mesh, all, -edge, edge, 0, COLOURS.asphalt);
  const inner = edge - ROAD.edgeLineInset;
  band(mesh, all, -inner - ROAD.lineWidth, -inner, ROAD.lineAbove, COLOURS.line);
  band(mesh, all, inner, inner + ROAD.lineWidth, ROAD.lineAbove, COLOURS.line);
  dashes(mesh, all);
  for (const d of postsBetween(Math.max(0, from), Math.min(track.length, to))) {
    const [at] = sections(track, origin, d, d + ROAD.step);
    if (at) post(mesh, at);
  }
  return mesh.build();
}

/** Where the camera is and where it looks, in the frame of `origin`. */
export interface Camera {
  readonly eye: Vec3;
  readonly target: Vec3;
}

/**
 * The camera of the rider at `distance`: `ROAD.eyeHeight` m above the road, looking at the mean
 * of the road's points `ROAD.lookAhead` m ahead (`ROAD.lookHeight` m above them). At the route's
 * end it looks on along its last direction.
 */
export function cameraAt(track: Track, origin: Origin, distance: number): Camera {
  const at = pointAt(track, origin, distance);
  const eye: Vec3 = [at[0], at[1] + ROAD.eyeHeight, at[2]];
  const ahead = ROAD.lookAhead.map((m) => {
    const d = distance + m;
    if (d <= track.length) return pointAt(track, origin, d);
    // Beyond the end the route goes on straight and level.
    const end = pointAt(track, origin, track.length);
    const before = pointAt(track, origin, Math.max(0, track.length - ROAD.step));
    const length = Math.hypot(end[0] - before[0], end[2] - before[2]) || 1;
    const over = d - track.length;
    return [
      end[0] + ((end[0] - before[0]) / length) * over,
      end[1],
      end[2] + ((end[2] - before[2]) / length) * over,
    ] as Vec3;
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

/**
 * What the road view keeps around the rider: the road from `ROAD.behind` m behind to `ROAD.ahead`
 * m ahead, in a frame whose origin is where it was built. It is built anew once the rider moved
 * `ROAD.rebuildAfter` m from there, or went back behind its start.
 */
export class RoadWindow {
  private built: { readonly at: number; readonly origin: Origin; readonly mesh: Mesh } | undefined;

  constructor(private readonly track: Track) {}

  /** The window for `distance`, and whether it was built anew for it. */
  at(distance: number): {
    readonly origin: Origin;
    readonly mesh: Mesh;
    readonly rebuilt: boolean;
  } {
    const built = this.built;
    if (built && distance >= built.at && distance - built.at < ROAD.rebuildAfter) {
      return { origin: built.origin, mesh: built.mesh, rebuilt: false };
    }
    const place = placeAt(this.track, distance);
    const origin = {
      latitude: place.latitude,
      longitude: place.longitude,
      elevation: place.elevation,
    };
    const mesh = roadMesh(
      this.track,
      origin,
      distance - ROAD.behind,
      distance + ROAD.ahead + ROAD.rebuildAfter,
    );
    this.built = { at: distance, origin, mesh };
    return { origin, mesh, rebuilt: true };
  }
}
