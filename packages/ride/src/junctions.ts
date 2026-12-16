// SPDX-License-Identifier: AGPL-3.0-or-later

import { EARTH_RADIUS, placeAt, type Track } from './route-track.ts';

/**
 * Where a rider on one video route can turn onto another (ADR 0169): found from the tracks'
 * geometry alone, so that camera tracks and packages not matched to a map take part too.
 */
export const JUNCTION = Object.freeze({
  /** m between two samples of a track. */
  spacing: 5,
  /** m within which a point of the other track meets this one. */
  near: 20,
  /** m within which the other track's first metres meet this one: a video that starts on it. */
  startNear: 30,
  /** m before and after a sample its heading is measured over. */
  headingBase: 25,
  /** Degrees up to which two tracks run the same way. */
  shared: 30,
  /** Degrees from which the other track runs against this one: a U-turn, never offered. */
  opposite: 150,
  /** m two tracks must run the same way to count as a shared road. */
  sharedMin: 50,
  /** m of the other route that must be left after the entry. */
  minRemaining: 1000,
  /** m before this route's end within which no junction is offered. */
  endMargin: 200,
  /** m within which junctions become one. */
  merge: 50,
  /** m before and after the fork where approach and exit headings are read. */
  sideAhead: 50,
  /** Degrees within which the other track leaves straight ahead. */
  straight: 20,
  /** m of the other track after the junction, checked to lie away from this one. */
  apart: 200,
  /** m the other track must lie away from this one `apart` m after the junction. */
  apartBy: 30,
  /** m along a route between two places where it rides its own road the other way, at least (ADR 0171). */
  selfApart: 200,
  /** m a route rides its own road back, at least, to be turned round onto itself: hairpins are shorter. */
  selfMin: 300,
});

export type JunctionSide = 'left' | 'right' | 'straight';

/** One way at a junction onto another route. */
export interface JunctionOption {
  /** The other route's id. */
  readonly route: string;
  /** m along the other route where the rider joins it. */
  readonly entry: number;
  readonly side: JunctionSide;
  /** m of the other route left after the entry. */
  readonly remaining: number;
}

/** A place on this route (`at`, m along it) where other routes can be turned onto. */
export interface Junction {
  readonly at: number;
  readonly staySide: JunctionSide;
  readonly options: readonly JunctionOption[];
}

export interface OtherRoute {
  readonly id: string;
  readonly track: Track;
}

interface Samples {
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** Heading, radians counter-clockwise from east. */
  readonly heading: Float64Array;
  readonly length: number;
}

interface Frame {
  readonly latitude: number;
  readonly longitude: number;
  readonly cos: number;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const degrees = (value: number) => (value * 180) / Math.PI;

/** The angle from `a` to `b`, radians within (−π, π]. */
function turn(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

function sample(track: Track, frame: Frame): Samples {
  const { spacing, headingBase } = JUNCTION;
  const count = Math.max(2, Math.floor(track.length / spacing) + 1);
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    const place = placeAt(track, Math.min(track.length, i * spacing));
    x[i] = EARTH_RADIUS * radians(place.longitude - frame.longitude) * frame.cos;
    y[i] = EARTH_RADIUS * radians(place.latitude - frame.latitude);
  }
  const reach = Math.round(headingBase / spacing);
  const heading = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    const a = Math.max(0, i - reach);
    const b = Math.min(count - 1, i + reach);
    heading[i] = Math.atan2((y[b] ?? 0) - (y[a] ?? 0), (x[b] ?? 0) - (x[a] ?? 0));
  }
  return { x, y, heading, length: count };
}

/** The samples of a track in cells, to find the nearest one quickly. */
class Grid {
  private readonly cells = new Map<string, number[]>();
  constructor(
    private readonly samples: Samples,
    private readonly size: number,
  ) {
    for (let j = 0; j < samples.length; j += 1) {
      const key = this.key(samples.x[j] ?? 0, samples.y[j] ?? 0);
      const cell = this.cells.get(key);
      if (cell) cell.push(j);
      else this.cells.set(key, [j]);
    }
  }
  private key(x: number, y: number, dx = 0, dy = 0): string {
    return `${Math.floor(x / this.size) + dx},${Math.floor(y / this.size) + dy}`;
  }
  /** The nearest sample within `within` (m) of (x, y) that `accept` keeps, or −1. */
  nearest(
    x: number,
    y: number,
    within: (j: number) => number,
    accept: (j: number) => boolean = () => true,
  ): { j: number; distance: number } {
    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (const j of this.cells.get(this.key(x, y, dx, dy)) ?? []) {
          const d = Math.hypot((this.samples.x[j] ?? 0) - x, (this.samples.y[j] ?? 0) - y);
          if (d <= within(j) && d < bestDistance && accept(j)) {
            best = j;
            bestDistance = d;
          }
        }
      }
    }
    return { j: best, distance: bestDistance };
  }
}

interface Meeting {
  readonly i: number;
  readonly j: number;
  readonly distance: number;
}

/** Consecutive meetings of two tracks, a gap of up to two samples allowed. */
function runs(meetings: readonly (Meeting | undefined)[]): Meeting[][] {
  const out: Meeting[][] = [];
  let current: Meeting[] = [];
  let gap = 0;
  for (const meeting of meetings) {
    if (meeting) {
      current.push(meeting);
      gap = 0;
    } else if (current.length > 0 && ++gap > 2) {
      out.push(current);
      current = [];
      gap = 0;
    }
  }
  if (current.length > 0) out.push(current);
  return out;
}

/** The longest stretch of a run (samples of A) whose angles all pass `test`. */
function longestStretch(
  run: readonly Meeting[],
  angles: readonly number[],
  test: (angle: number) => boolean,
): number {
  let longest = 0;
  let from: number | undefined;
  run.forEach((m, k) => {
    if (test(angles[k] ?? 0)) {
      from ??= m.i;
      longest = Math.max(longest, m.i - from);
    } else {
      from = undefined;
    }
  });
  return longest;
}

/** Compare the approach with each exit separately. The centred heading at the fork
 * already includes the bend of the current route. Sample clear of that bend on both sides. */
function sideOf(a: Samples, i: number, b: Samples, j: number): JunctionSide {
  const offset = Math.round(JUNCTION.sideAhead / JUNCTION.spacing);
  const approach = a.heading[Math.max(0, i - offset)] ?? 0;
  const exit = b.heading[Math.min(b.length - 1, j + offset)] ?? 0;
  const angle = degrees(turn(approach, exit));
  if (Math.abs(angle) <= JUNCTION.straight) return 'straight';
  return angle > 0 ? 'left' : 'right';
}

/** The junctions where `from` meets one other track, each with that track's option. */
function junctionsWith(
  a: Samples,
  aGrid: Grid,
  aLength: number,
  other: OtherRoute,
  b: Samples,
): Junction[] {
  const { spacing, near, startNear, shared, opposite, sharedMin, minRemaining, endMargin } =
    JUNCTION;
  const grid = new Grid(b, Math.max(near, startNear) * 2);
  const startSamples = startNear / spacing;
  const within = (j: number) => (j < startSamples ? startNear : near);
  const meetings: (Meeting | undefined)[] = [];
  for (let i = 0; i < a.length; i += 1) {
    const { j, distance } = grid.nearest(a.x[i] ?? 0, a.y[i] ?? 0, within);
    meetings.push(j < 0 ? undefined : { i, j, distance });
  }
  const found: Junction[] = [];
  const offer = (i: number, j: number) => {
    // A real fork or crossing leaves: B does not run on beside A.
    const ahead = Math.min(b.length - 1, j + Math.round(JUNCTION.apart / spacing));
    if (aGrid.nearest(b.x[ahead] ?? 0, b.y[ahead] ?? 0, () => JUNCTION.apartBy).j >= 0) return;
    const at = i * spacing;
    const entry = Math.min(other.track.length, j * spacing);
    const remaining = other.track.length - entry;
    if (remaining >= minRemaining && at <= aLength - endMargin) {
      found.push({
        at,
        staySide: sideOf(a, i, a, i),
        options: [{ route: other.id, entry, side: sideOf(a, i, b, j), remaining }],
      });
    }
  };
  for (const run of runs(meetings)) {
    const angles = run.map((m) => degrees(turn(a.heading[m.i] ?? 0, b.heading[m.j] ?? 0)));
    // The same road ridden the other way, its hairpins included: never a junction.
    if (
      longestStretch(run, angles, (angle) => Math.abs(angle) >= opposite) * spacing >=
      sharedMin
    ) {
      continue;
    }
    // Stretches where both run the same way, B moving forward with A.
    let sharedFound = false;
    let start = -1;
    for (let k = 0; k <= run.length; k += 1) {
      const m = run[k];
      const previous = run[k - 1];
      const same =
        m !== undefined &&
        Math.abs(angles[k] ?? 180) <= shared &&
        (start < 0 || previous === undefined || m.j >= previous.j);
      if (same && start < 0) start = k;
      if (!same && start >= 0) {
        const begin = run[start] as Meeting;
        const end = run[k - 1] as Meeting;
        if ((end.i - begin.i) * spacing >= sharedMin) {
          sharedFound = true;
          offer(end.i, end.j);
        }
        start = same ? k : -1;
      }
    }
    if (sharedFound) continue;
    // A crossing or a turn-off: where the two lie closest, crossing at an angle.
    let best: Meeting | undefined;
    run.forEach((m, k) => {
      const angle = angles[k] ?? 0;
      if (Math.abs(angle) >= shared && Math.abs(angle) <= opposite) {
        if (!best || m.distance < best.distance) {
          best = m;
        }
      }
    });
    if (best) {
      offer(best.i, best.j);
    } else {
      // B starts on A without a shared stretch long enough: its first metres say the way.
      const startMeeting = run.find((m) => m.j < startSamples);
      if (startMeeting && Math.abs(angles[run.indexOf(startMeeting)] ?? 180) < shared) {
        offer(startMeeting.i, startMeeting.j);
      }
    }
  }
  return found;
}

function bounds(s: Samples): [number, number, number, number] {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < s.length; i += 1) {
    minX = Math.min(minX, s.x[i] ?? 0);
    maxX = Math.max(maxX, s.x[i] ?? 0);
    minY = Math.min(minY, s.y[i] ?? 0);
    maxY = Math.max(maxY, s.y[i] ?? 0);
  }
  return [minX, minY, maxX, maxY];
}

function overlaps(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
  margin: number,
): boolean {
  return (
    a[0] - margin <= b[2] && b[0] - margin <= a[2] && a[1] - margin <= b[3] && b[1] - margin <= a[3]
  );
}

/**
 * The junctions of `from` with `others`, in order along `from`. Each option names a route other
 * than `from`, joined forward from its `entry`; junctions within `JUNCTION.merge` m are one, with
 * at most one option per route.
 */
export function findJunctions(from: Track, others: readonly OtherRoute[]): Junction[] {
  const origin = from.points[0];
  if (!origin) return [];
  const frame: Frame = {
    latitude: origin.latitude,
    longitude: origin.longitude,
    cos: Math.cos(radians(origin.latitude)),
  };
  const a = sample(from, frame);
  const aBounds = bounds(a);
  const aGrid = new Grid(a, Math.max(JUNCTION.near, JUNCTION.startNear) * 2);
  const found: Junction[] = [];
  for (const other of others) {
    if (other.track.points.length < 2) continue;
    const b = sample(other.track, frame);
    if (!overlaps(aBounds, bounds(b), JUNCTION.startNear)) continue;
    found.push(...junctionsWith(a, aGrid, from.length, other, b));
  }
  return mergeJunctions(found);
}

/**
 * Junctions of one route from several findings as one list in order along it: those within
 * `JUNCTION.merge` m become one, with at most one option per route (the first found).
 */
export function mergeJunctions(junctions: readonly Junction[]): Junction[] {
  const found = junctions.flatMap(({ at, staySide, options }) =>
    options.map((option) => ({ at, staySide, option })),
  );
  found.sort((p, q) => p.at - q.at || p.option.route.localeCompare(q.option.route));
  const merged: { at: number; staySide: JunctionSide; options: JunctionOption[] }[] = [];
  for (const { at, staySide, option } of found) {
    const last = merged.at(-1);
    if (last && at - last.at <= JUNCTION.merge) {
      if (!last.options.some((o) => o.route === option.route)) last.options.push(option);
    } else {
      merged.push({ at, staySide, options: [option] });
    }
  }
  return merged;
}

/** m between two knots of a stretch where a route can be turned round onto. */
export const REVERSAL_KNOT = 100;

/**
 * A stretch of this route where another runs the same road the other way (ADR 0170): the rider
 * can turn round onto it. Its knots pair m along this route with m along the other, in order
 * along this route; between them the other's m is linear. At every knot at least
 * `JUNCTION.minRemaining` m of the other route are left.
 */
export interface Reversal {
  readonly route: string;
  readonly knots: readonly (readonly [number, number])[];
}

/** m along the other route where a rider at `at` m of this one turns round onto it; none outside the stretch. */
export function reversalEntry(reversal: Reversal, at: number): number | undefined {
  const { knots } = reversal;
  for (let k = 0; k < knots.length - 1; k += 1) {
    const [a0, b0] = knots[k] as readonly [number, number];
    const [a1, b1] = knots[k + 1] as readonly [number, number];
    if (at >= a0 && at <= a1) return a1 > a0 ? b0 + ((at - a0) / (a1 - a0)) * (b1 - b0) : b0;
  }
  return undefined;
}

/**
 * The stretches where one other track runs this one's road the other way; with `self`, where the
 * track runs its own road back, at least `JUNCTION.selfApart` m further along or back.
 */
function reversalsWith(a: Samples, other: OtherRoute, b: Samples, self = false): Reversal[] {
  const { spacing, near, opposite, minRemaining, selfApart } = JUNCTION;
  const sharedMin = self ? JUNCTION.selfMin : JUNCTION.sharedMin;
  const grid = new Grid(b, near * 2);
  const apart = selfApart / spacing;
  const meetings: (Meeting | undefined)[] = [];
  for (let i = 0; i < a.length; i += 1) {
    // On its own track the nearest point is the rider's own: only the way back, far enough along, counts.
    const accept = self
      ? (j: number) =>
          Math.abs(i - j) >= apart &&
          Math.abs(degrees(turn(a.heading[i] ?? 0, b.heading[j] ?? 0))) >= opposite
      : undefined;
    const { j, distance } = grid.nearest(a.x[i] ?? 0, a.y[i] ?? 0, () => near, accept);
    const against =
      j >= 0 && Math.abs(degrees(turn(a.heading[i] ?? 0, b.heading[j] ?? 0))) >= opposite;
    meetings.push(against ? { i, j, distance } : undefined);
  }
  const found: Reversal[] = [];
  const every = Math.round(REVERSAL_KNOT / spacing);
  // A stretch is unbroken while B runs backwards along A: no gap, B's m never rising.
  let stretch: Meeting[] = [];
  const close = () => {
    const first = stretch[0];
    const last = stretch.at(-1);
    if (first && last && (last.i - first.i) * spacing >= sharedMin) {
      const knots = stretch
        .filter((m, k) => k % every === 0 || m === last)
        .map((m) => [m.i * spacing, Math.min(other.track.length, m.j * spacing)] as const)
        .filter(([, entry]) => other.track.length - entry >= minRemaining);
      if (knots.length >= 2) found.push({ route: other.id, knots });
    }
    stretch = [];
  };
  for (const meeting of meetings) {
    const previous = stretch.at(-1);
    if (!meeting || (previous && (meeting.i !== previous.i + 1 || meeting.j > previous.j))) close();
    if (meeting) stretch.push(meeting);
  }
  close();
  return found;
}

/**
 * Where on `from` a rider can turn round onto one of `others` (ADR 0170): the stretches where it
 * runs the same road the other way for at least `JUNCTION.sharedMin` m, in order along `from`.
 * Given `self`, `from`'s own id, also where it rides its own road back for at least
 * `JUNCTION.selfMin` m (ADR 0171), turned round onto as the route `self`.
 */
export function findReversals(
  from: Track,
  others: readonly OtherRoute[],
  self?: string,
): Reversal[] {
  const origin = from.points[0];
  if (!origin) return [];
  const frame: Frame = {
    latitude: origin.latitude,
    longitude: origin.longitude,
    cos: Math.cos(radians(origin.latitude)),
  };
  const a = sample(from, frame);
  const aBounds = bounds(a);
  const found: Reversal[] = [];
  for (const other of others) {
    if (other.track.points.length < 2) continue;
    const b = sample(other.track, frame);
    if (!overlaps(aBounds, bounds(b), JUNCTION.near)) continue;
    found.push(...reversalsWith(a, other, b));
  }
  if (self !== undefined) found.push(...reversalsWith(a, { id: self, track: from }, a, true));
  return found.sort(
    (p, q) => (p.knots[0]?.[0] ?? 0) - (q.knots[0]?.[0] ?? 0) || p.route.localeCompare(q.route),
  );
}
