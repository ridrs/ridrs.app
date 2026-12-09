// SPDX-License-Identifier: AGPL-3.0-or-later

/*
 * The timetable of the native video layer (ADR 0144): the video time over display time, computed
 * here from the same presentation and clock as the canvas, and only evaluated by the layer.
 */

export const TIMETABLE = Object.freeze({
  /** Video seconds a merged segment may stray from the video time it stands for. */
  tolerance: 0.002,
});

/** One stretch of a timetable: from the display time `from` (ms) on, the video time `time` (s) at `rate`. */
export interface Segment {
  readonly from: number;
  readonly time: number;
  /** Video seconds per display second. */
  readonly rate: number;
}

/** The video time over display time, as far as the presented state is known (`to`, ms). */
export interface Timetable {
  readonly segments: readonly Segment[];
  readonly to: number;
}

/**
 * The video time (s) the timetable gives at the display time `time` (ms). Before its first
 * segment it gives that segment's start, beyond its end the time at its end: the video holds, as
 * the presentation holds its last sample.
 */
export function timetableAt(table: Timetable, time: number): number {
  const segments = table.segments;
  let index = segments.length - 1;
  while (index > 0 && (segments[index]?.from ?? 0) > time) {
    index -= 1;
  }
  const segment = segments[index];
  if (!segment) {
    return 0;
  }
  const at = Math.min(Math.max(time, segment.from), table.to);
  return segment.time + (segment.rate * (at - segment.from)) / 1000;
}

/**
 * The timetable of `videoTimeAt` from the display time `from` to `to` (ms), asked every `step` ms:
 * straight segments through the asked points, each as long as it stays within the tolerance of
 * every point it passes.
 */
export function buildTimetable(
  videoTimeAt: (time: number) => number,
  from: number,
  to: number,
  step: number,
): Timetable {
  const times: number[] = [];
  for (let time = from; time < to - 1e-9; time += step) {
    times.push(time);
  }
  times.push(to);
  const values = times.map(videoTimeAt);
  const segments: Segment[] = [];
  let start = 0;
  while (start < times.length - 1) {
    // The farthest point the line from `start` reaches without straying from the points between.
    let end = start + 1;
    while (end + 1 < times.length && straight(times, values, start, end + 1)) {
      end += 1;
    }
    segments.push(segment(times, values, start, end));
    start = end;
  }
  if (segments.length === 0) {
    segments.push({ from, time: values[0] ?? 0, rate: 0 });
  }
  return { segments, to };
}

function segment(
  times: readonly number[],
  values: readonly number[],
  start: number,
  end: number,
): Segment {
  const from = times[start] ?? 0;
  const time = values[start] ?? 0;
  return { from, time, rate: (((values[end] ?? 0) - time) / ((times[end] ?? 0) - from)) * 1000 };
}

function straight(
  times: readonly number[],
  values: readonly number[],
  start: number,
  end: number,
): boolean {
  const { from, time, rate } = segment(times, values, start, end);
  for (let i = start + 1; i < end; i += 1) {
    if (
      Math.abs(time + (rate * ((times[i] ?? 0) - from)) / 1000 - (values[i] ?? 0)) >
      TIMETABLE.tolerance
    ) {
      return false;
    }
  }
  return true;
}
