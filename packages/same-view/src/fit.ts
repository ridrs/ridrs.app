// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Track } from '@ridrs/ride';
import {
  type Lens,
  type Origin,
  type Pose,
  pixelOfDirection,
  poseWith,
  type Vec3,
} from '@ridrs/road-view';
import { levenbergMarquardt } from 'ml-levenberg-marquardt';

/**
 * A video's lens found from skylines (ADR 0165). Far mountains are seen in the same directions
 * from a lens a little higher or to the side, so their skyline tells a lens's field of view, turn,
 * tilt and roll, not its height or side: those are given.
 *
 * The skylines are compared column by column of the frames: where the road view's skyline,
 * seen through the lens, crosses a column, against the frame's skyline there. Every column with a
 * skyline counts once whatever the lens, so a wider lens is not favoured for seeing more.
 */

/** A frame of a video at a distance of the route: its skyline, and the road view's there. */
export interface SkylineFrame {
  /** m of the route the frame shows. */
  readonly distance: number;
  /** The frame's skyline: a row per column, -1 where it has none (`skylineOf`). */
  readonly skyline: Int32Array;
  /** Directions of the road view's skyline at that distance, in the frame of the origin. */
  readonly ridge: readonly Vec3[];
}

/** What a fit found. */
export interface LensFit {
  readonly lens: Lens;
  /** rad: each frame's own turn and tilt on top of the lens, zero in the mean. */
  readonly frames: readonly { readonly yaw: number; readonly pitch: number }[];
  /** px: the median distance of the road view's skyline from the frames', outliers left out. */
  readonly median: number;
  /** Share of the compared columns that were kept: the rest were hidden by trees, roofs, clouds. */
  readonly kept: number;
  /** Columns compared: those where both skylines are. */
  readonly columns: number;
}

const DEG = Math.PI / 180;

export const FIT = Object.freeze({
  /** rad a frame's own turn and tilt are expected to stay within: they are held there softly. */
  frameSpread: DEG,
  /**
   * px scales of the robust distance, one fit each: a column much farther off than the scale
   * counts little (Cauchy), so trees, roofs and clouds in front of the skyline do not pull the lens.
   */
  scales: [12, 4, 1.5],
  /** px a column is never left out within, and times the median absolute deviation beyond which it is. */
  keepWithin: 3,
  keepMads: 3,
  /** rad offsets of the coarse search around the start: field of view, turn and tilt. */
  coarseFov: [-15, -12.5, -10, -7.5, -5, -2.5, 0, 2.5, 5, 7.5, 10, 12.5, 15].map((d) => d * DEG),
  coarseYaw: [-6, -4, -2, 0, 2, 4, 6].map((d) => d * DEG),
  coarsePitch: [-10, -8, -6, -4, -2, 0, 2, 4, 6, 8, 10].map((d) => d * DEG),
  /** px a column counts at most: also where the road view's skyline does not cross it. */
  cap: 15,
  /** Every how many columns of a frame are compared. */
  everyColumn: 2,
  /** rad beyond the start's half width of view within which the road view's skyline is kept. */
  around: 30 * DEG,
});

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const median = (values: number[]) => {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

/** A distance whose square is Cauchy's loss at `scale`: about `r` near zero, growing slowly far off. */
const robust = (r: number, scale: number) =>
  Math.sign(r) * scale * Math.sqrt(Math.log1p((r / scale) ** 2));

/**
 * The row where a ridge seen through a pose crosses each of the columns `columns` (px, a pixel's
 * centre at +0.5); NaN where it does not. Between two neighbouring points of the ridge, linear.
 */
export function ridgeRows(
  ridge: readonly Vec3[],
  pose: Pose,
  fovY: number,
  width: number,
  height: number,
  columns: readonly number[],
): Float64Array {
  let lastIn = false;
  const pairs: [number, number, number, number][] = [];
  let prev: [number, number] | undefined;
  for (const d of ridge) {
    const at = pixelOfDirection(pose, fovY, width, height, d);
    // Neighbouring points of the ridge make a piece; a point behind the lens breaks it.
    if (at && prev && Math.abs(at[0] - prev[0]) < width / 4)
      pairs.push([prev[0], prev[1], at[0], at[1]]);
    prev = at;
    lastIn = at !== undefined;
  }
  // The ridge closes on itself around the horizon.
  const first = ridge[0];
  if (first && lastIn && prev) {
    const at = pixelOfDirection(pose, fovY, width, height, first);
    if (at && Math.abs(at[0] - prev[0]) < width / 4) pairs.push([prev[0], prev[1], at[0], at[1]]);
  }
  const out = new Float64Array(columns.length).fill(Number.NaN);
  for (const [x0, y0, x1, y1] of pairs) {
    const lo = Math.min(x0, x1);
    const hi = Math.max(x0, x1);
    if (hi < 0 || lo > width || hi === lo) continue;
    // The columns ascend: the first at or after `lo`, then on while within `hi`.
    let a = 0;
    let b = columns.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if ((columns[m] as number) < lo) a = m + 1;
      else b = m;
    }
    for (let i = a; i < columns.length; i += 1) {
      const c = columns[i] as number;
      if (c > hi) break;
      const y = y0 + ((y1 - y0) * (c - x0)) / (x1 - x0);
      // Where the ridge folds over a column, its highest crossing is the skyline.
      const was = out[i] as number;
      if (Number.isNaN(was) || y < was) out[i] = y;
    }
  }
  return out;
}

/**
 * The lens of a video from its frames' skylines against the road view's, starting from `start`
 * (its height and side kept): a coarse search of field of view, turn and tilt, then fits with a
 * robust distance at narrowing scales, each frame's own turn and tilt beside the lens's.
 */
export function fitLens(
  track: Track,
  origin: Origin,
  frames: readonly SkylineFrame[],
  width: number,
  height: number,
  start: Lens,
): LensFit {
  const n = frames.length;
  const lensOf = (p: readonly number[]): Lens => ({
    ...start,
    fovY: p[0] as number,
    yaw: p[1] as number,
    pitch: p[2] as number,
    roll: p[3] as number,
  });
  const poseOf = (p: readonly number[], k: number): Pose => {
    const lens = lensOf(p);
    return poseWith(track, origin, (frames[k] as SkylineFrame).distance, {
      ...lens,
      yaw: lens.yaw + (p[4 + k] as number),
      pitch: lens.pitch + (p[4 + n + k] as number),
    });
  };

  // The columns compared: those of each frame where it has a skyline.
  const columns: { frame: number; at: number[]; sky: number[] }[] = frames.map((f, k) => {
    const at: number[] = [];
    const sky: number[] = [];
    for (let c = 0; c < width; c += FIT.everyColumn) {
      const row = f.skyline[c] as number;
      if (row < 0) continue;
      at.push(c + 0.5);
      sky.push(row);
    }
    return { frame: k, at, sky };
  });
  const count = columns.reduce((sum, c) => sum + c.at.length, 0);

  // The road view's skyline around where each frame looks.
  const halfWidth = Math.atan(Math.tan(start.fovY / 2) * (width / height));
  const reach = Math.cos(Math.min(Math.PI, halfWidth + FIT.around + Math.abs(start.yaw)));
  const ridges = frames.map((f) => {
    const look = poseWith(track, origin, f.distance, {
      ...start,
      yaw: 0,
      pitch: 0,
      roll: 0,
    }).forward;
    return f.ridge.filter((d) => dot(d, look) >= reach);
  });

  /** Where each frame's columns begin among all compared columns. */
  const firstOf: number[] = [];
  columns.reduce((at, c) => {
    firstOf.push(at);
    return at + c.at.length;
  }, 0);
  /** px of a frame's compared columns: the road view's skyline below the frame's; NaN where it is not. */
  const frameDistances = (p: readonly number[], k: number, out: Float64Array) => {
    const c = columns[k] as (typeof columns)[number];
    const rows = ridgeRows(ridges[k] as Vec3[], poseOf(p, k), p[0] as number, width, height, c.at);
    const first = firstOf[k] as number;
    for (let j = 0; j < c.at.length; j += 1)
      out[first + j] = (rows[j] as number) - (c.sky[j] as number);
  };
  const distancesOf = (p: readonly number[]): Float64Array => {
    const out = new Float64Array(count);
    for (let k = 0; k < n; k += 1) frameDistances(p, k, out);
    return out;
  };

  // Coarse: the field of view, turn and tilt that bring the most columns near, each capped.
  let params: number[] = [
    start.fovY,
    start.yaw,
    start.pitch,
    start.roll,
    ...new Array(2 * n).fill(0),
  ];
  let best = Number.POSITIVE_INFINITY;
  for (const df of FIT.coarseFov) {
    for (const dy of FIT.coarseYaw) {
      for (const dp of FIT.coarsePitch) {
        const p = [...params];
        p[0] = start.fovY + df;
        p[1] = start.yaw + dy;
        p[2] = start.pitch + dp;
        if ((p[0] as number) <= 10 * DEG) continue;
        let sum = 0;
        for (const r of distancesOf(p))
          sum += Number.isNaN(r) ? FIT.cap : Math.min(Math.abs(r), FIT.cap);
        if (sum < best) {
          best = sum;
          params = p;
        }
      }
    }
  }

  // Fine: x indexes a column, or past them a frame's own turn or tilt, held softly at zero.
  const x = Array.from({ length: count + 2 * n }, (_, i) => i);
  for (const scale of FIT.scales) {
    const residual = (r: number) => (Number.isNaN(r) ? robust(FIT.cap, scale) : robust(r, scale));
    const result = levenbergMarquardt(
      { x, y: new Array(x.length).fill(0) },
      (p) => {
        const distances = distancesOf(p);
        return (i) => {
          if (i >= count) return (p[4 + (i - count)] as number) / FIT.frameSpread;
          return residual(distances[i] as number);
        };
      },
      {
        initialValues: params,
        damping: 1e-2,
        // Central differences, each frame's own turn and tilt moving only that frame's columns.
        jacobianFunction: (p) => {
          const h = 1e-5;
          const grads: Float64Array[] = [];
          for (let j = 0; j < p.length; j += 1) {
            const up = [...p];
            const down = [...p];
            up[j] = (p[j] as number) + h;
            down[j] = (p[j] as number) - h;
            const a = new Float64Array(count).fill(Number.NaN);
            const b = new Float64Array(count).fill(Number.NaN);
            const own = j >= 4 ? (j - 4) % n : -1;
            for (let k = 0; k < n; k += 1) {
              if (own >= 0 && k !== own) continue;
              frameDistances(up, k, a);
              frameDistances(down, k, b);
            }
            const g = new Float64Array(count + 2 * n);
            for (let i = 0; i < count; i += 1) {
              const ra = a[i] as number;
              const rb = b[i] as number;
              g[i] =
                Number.isNaN(ra) && Number.isNaN(rb) ? 0 : (residual(ra) - residual(rb)) / (2 * h);
            }
            if (j >= 4) g[count + (j - 4)] = 1 / FIT.frameSpread;
            grads.push(g);
          }
          return (i) => grads.map((g) => g[i] as number);
        },
        maxIterations: 50,
        errorTolerance: 1e-9,
        minValues: [10 * DEG, -Math.PI, -Math.PI / 2, -Math.PI / 4, ...new Array(2 * n).fill(-0.2)],
        maxValues: [150 * DEG, Math.PI, Math.PI / 2, Math.PI / 4, ...new Array(2 * n).fill(0.2)],
      },
    );
    params = result.parameterValues;
  }

  // The columns kept: those not standing out from the rest.
  const seen = [...distancesOf(params)].filter((r) => !Number.isNaN(r));
  const mid = median(seen);
  const mad = median(seen.map((r) => Math.abs(r - mid)));
  const limit = Math.max(FIT.keepWithin, FIT.keepMads * 1.4826 * mad);
  const kept = seen.filter((r) => Math.abs(r) <= limit);
  return {
    lens: lensOf(params),
    frames: frames.map((_, k) => ({
      yaw: params[4 + k] as number,
      pitch: params[4 + n + k] as number,
    })),
    median: median(kept.map(Math.abs)),
    kept: seen.length ? kept.length / seen.length : 0,
    columns: seen.length,
  };
}
