// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Track } from '@ridrs/ride';
import { type Origin, pointAt, type Vec3 } from './geometry.ts';

/**
 * The road view seen as a video's camera saw it (ADR 0165): a lens mounted on a car, at a height
 * above the road and to the side of its line, turned, tilted and rolled against the road's
 * direction. Tilted means against the road: a camera on a car climbs and falls with it. Used to
 * compare the road view with a route's videos (brief 21), never by a ride.
 */
export interface Lens {
  /** rad, the vertical field of view. */
  readonly fovY: number;
  /** m above the road's line. */
  readonly height: number;
  /** m to the right of the road's line. */
  readonly side: number;
  /** rad to the right of the road's direction, about the road's up. */
  readonly yaw: number;
  /** rad up from the road's direction, after the turn. */
  readonly pitch: number;
  /** rad clockwise as the lens sees it: its top leans to the right. */
  readonly roll: number;
}

/** A lens set straight: 60° as the rider's view, 1.6 m above the line, along the road. */
export const STRAIGHT_LENS: Lens = Object.freeze({
  fovY: Math.PI / 3,
  height: 1.6,
  side: 0,
  yaw: 0,
  pitch: 0,
  roll: 0,
});

/** A lens set straight but for what `parts` give. */
export function lensWith(parts: Partial<Lens>): Lens {
  return { ...STRAIGHT_LENS, ...parts };
}

/** Where a lens is and where it looks: unit vectors in the frame of the origin (x east, y up, z south). */
export interface Pose {
  readonly eye: Vec3;
  readonly forward: Vec3;
  readonly up: Vec3;
  /** forward × up. */
  readonly right: Vec3;
}

/** The road at a distance: its centre, its direction (with its climb), its right (level) and its up. */
export interface RoadFrame {
  readonly centre: Vec3;
  readonly along: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
}

/** m before and after a distance over which the road's direction is taken. */
const ALONG = 5;

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec3): Vec3 => scale(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
/** `a` turned by `angle` towards `b`, both unit and at right angles. */
const turn = (a: Vec3, b: Vec3, angle: number): Vec3 =>
  add(scale(a, Math.cos(angle)), scale(b, Math.sin(angle)));

/** The road's frame at `distance` on its smoothed line (ADR 0160), its direction over ±5 m. */
export function roadFrameAt(track: Track, origin: Origin, distance: number): RoadFrame {
  const at = Math.min(Math.max(distance, 0), track.length);
  const before = pointAt(track, origin, Math.max(0, at - ALONG));
  const after = pointAt(track, origin, Math.min(track.length, at + ALONG));
  const along = unit([after[0] - before[0], after[1] - before[1], after[2] - before[2]]);
  const right = unit(cross(along, [0, 1, 0]));
  return { centre: pointAt(track, origin, at), along, right, up: cross(right, along) };
}

/** The pose of `lens` on the road at `distance`. */
export function poseWith(track: Track, origin: Origin, distance: number, lens: Lens): Pose {
  const road = roadFrameAt(track, origin, distance);
  const eye = add(road.centre, add(scale(road.up, lens.height), scale(road.right, lens.side)));
  // Turned about the road's up, then tilted about the turned right, then rolled about the view.
  const turned = turn(road.along, road.right, lens.yaw);
  const right0 = turn(road.right, scale(road.along, -1), lens.yaw);
  const forward = turn(turned, road.up, lens.pitch);
  const up0 = turn(road.up, scale(turned, -1), lens.pitch);
  const up = turn(up0, right0, lens.roll);
  return { eye, forward, up, right: cross(forward, up) };
}

/** The view matrix of a pose, column-major as WebGL takes it. */
export function viewOfPose(pose: Pose): Float32Array {
  const z = scale(pose.forward, -1);
  const x = pose.right;
  const y = pose.up;
  const e = pose.eye;
  // biome-ignore format: a matrix reads best in rows.
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, e), -dot(y, e), -dot(z, e), 1,
  ]);
}

/**
 * The direction a pixel of a picture `width` × `height` looks in through a lens of vertical field
 * of view `fovY`: `x` and `y` in px from the picture's top left corner, a pixel's centre at +0.5.
 */
export function directionOfPixel(
  pose: Pose,
  fovY: number,
  width: number,
  height: number,
  x: number,
  y: number,
): Vec3 {
  const t = Math.tan(fovY / 2);
  const nx = ((2 * x) / width - 1) * t * (width / height);
  const ny = (1 - (2 * y) / height) * t;
  return unit(add(pose.forward, add(scale(pose.right, nx), scale(pose.up, ny))));
}

/** Where a direction lands in the picture, in px as `directionOfPixel` takes them; none behind the lens. */
export function pixelOfDirection(
  pose: Pose,
  fovY: number,
  width: number,
  height: number,
  direction: Vec3,
): [number, number] | undefined {
  const ahead = dot(direction, pose.forward);
  if (ahead <= 1e-9) return undefined;
  const t = Math.tan(fovY / 2);
  const nx = dot(direction, pose.right) / ahead / (t * (width / height));
  const ny = dot(direction, pose.up) / ahead / t;
  return [((nx + 1) * width) / 2, ((1 - ny) * height) / 2];
}

/**
 * The classes Godot's route scene draws in flat colours (its capture mode's `classes`), to compare
 * it with a segmented frame of a video: the sky, the terrain (ADR 0163), the road with what is
 * built along it (its lines, posts, tunnels and bridges), and the world's buildings and trees
 * (ADR 0168).
 */
export const VIEW_CLASSES = ['sky', 'terrain', 'road', 'building', 'tree'] as const;
export type ViewClass = (typeof VIEW_CLASSES)[number];

/** 0–255 RGB of each class: far apart, so that a pixel blended at an edge reads as its nearer one. */
export const CLASS_COLOURS: Readonly<Record<ViewClass, readonly [number, number, number]>> =
  Object.freeze({
    sky: [0, 0, 255],
    terrain: [0, 255, 0],
    road: [255, 0, 0],
    building: [255, 255, 0],
    tree: [0, 255, 255],
  });

/** The class of a pixel drawn with `classes`: the nearest class colour. */
export function classOfColour(r: number, g: number, b: number): ViewClass {
  let best: ViewClass = 'sky';
  let nearest = Number.POSITIVE_INFINITY;
  for (const c of VIEW_CLASSES) {
    const [cr, cg, cb] = CLASS_COLOURS[c];
    const d = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (d < nearest) {
      nearest = d;
      best = c;
    }
  }
  return best;
}
