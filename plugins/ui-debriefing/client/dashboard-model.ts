// SPDX-License-Identifier: AGPL-3.0-or-later

import type { HeartRateZones, PowerZones, RideSummary } from '@ridrs/contracts';
import { defaultHeartRateZones, defaultPowerZones, type TrainingZones, zoneOf } from '@ridrs/workout';

/**
 * The zone colours, cool to hot (structured-workouts.md, section 6), as `ui-workout-chart` draws
 * them; plugins share no code, so the ramp is repeated here. `count` zones spread over the ten.
 */
const ZONE_RAMP = [
  '#0a3aff',
  '#59a6cf',
  '#0ffae3',
  '#99db94',
  '#f5ff3d',
  '#d0a771',
  '#f68c14',
  '#fe2966',
  '#ff70e0',
  '#8b49fa',
] as const;

export function zoneColour(zone: number, count: number): string {
  const slots = ZONE_RAMP.length;
  const total = Math.min(Math.max(Math.round(count), 1), slots);
  const index = Math.min(Math.max(Math.round(zone), 1), Math.max(count, 1)) - 1;
  const slot = count > slots ? Math.min(index, slots - 1) : total === 1 ? 0 : Math.round((index * (slots - 1)) / (total - 1));
  return ZONE_RAMP[slot] ?? ZONE_RAMP[0];
}

/** A band of the histogram's background: one of the athlete's zones, over its own range of values. */
export interface ZoneBand {
  /** 1-based. */
  readonly zone: number;
  readonly name?: string;
  readonly from: number;
  readonly to: number;
  readonly colour: string;
}

/** A bar: the time at the whole values from `from` to `to` (both included). */
export interface HistogramBar {
  readonly from: number;
  readonly to: number;
  readonly seconds: number;
  /** Of the time with a reading, unrounded. */
  readonly percent: number;
  /** 1-based: the zone the middle of the bar lies in, as its band shows it. */
  readonly zone: number;
}

export interface Histogram {
  /** The linear axis, from `min` to `max`, ticks at multiples of `step`. */
  readonly min: number;
  readonly max: number;
  readonly ticks: readonly number[];
  readonly binWidth: number;
  /** Every bin of the axis that holds time; bins without are not drawn. */
  readonly bars: readonly HistogramBar[];
  readonly peakSeconds: number;
  readonly bands: readonly ZoneBand[];
  readonly seconds: number;
  /** The highest value with a reading. */
  readonly maximum: number;
  /** The mean of the values, weighted by their time. */
  readonly average: number;
}

export interface HistogramOptions {
  /** The bin widths to choose from, finest first: the first that fits `maxBins` is used. */
  readonly binWidths: readonly number[];
  readonly maxBins: number;
  /** The axis starts at 0 (power), else a round number below the first zone and the readings. */
  readonly fromZero: boolean;
}

/** The power histogram's bins: 5 W, wider where the axis would hold too many to read. */
export const POWER_BINS = [5, 10, 20, 25, 50] as const;
/** The heart rate histogram's bins: 2 bpm, wider where needed. */
export const HEART_RATE_BINS = [2, 4, 5, 10] as const;

/**
 * The distribution of a ride's readings, `secondsAt` being the seconds at each whole value (a
 * lost sensor is no reading; 0 W is one), over the bands of the athlete's `zones` at their real
 * widths. The axis takes in every zone bound, a margin past the last one, and every reading.
 */
export function histogram(
  secondsAt: Readonly<Record<string, number>>,
  zones: TrainingZones,
  options: HistogramOptions,
): Histogram | undefined {
  const readings = Object.entries(secondsAt)
    .map(([value, seconds]) => ({ value: Number(value), seconds }))
    .filter(({ value, seconds }) => Number.isFinite(value) && seconds > 0);
  const seconds = readings.reduce((sum, each) => sum + each.seconds, 0);
  if (seconds === 0) return undefined;
  const values = readings.map((each) => each.value);
  const lowest = Math.min(...values);
  const maximum = Math.max(...values);
  const average = readings.reduce((sum, each) => sum + each.value * each.seconds, 0) / seconds;

  const bounds = zones.flatMap((zone) => (zone.upTo === undefined ? [] : [zone.upTo]));
  const first = bounds[0] ?? lowest;
  const last = bounds.at(-1) ?? maximum;
  const low = options.fromZero ? 0 : Math.min(lowest, first * 0.75);
  const high = Math.max(maximum + 1, last + Math.max((last - low) * 0.15, 10));
  const step = niceStep(high - low, 6);
  const min = Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step;
  const binWidth =
    options.binWidths.find((width) => (max - min) / width <= options.maxBins) ?? options.binWidths.at(-1) ?? step;

  const binned = new Map<number, number>();
  for (const { value, seconds: at } of readings) {
    const from = min + Math.floor((value - min) / binWidth) * binWidth;
    binned.set(from, (binned.get(from) ?? 0) + at);
  }
  const bars = [...binned.entries()]
    .sort(([a], [b]) => a - b)
    .map(([from, at]) => ({
      from,
      to: from + binWidth - 1,
      seconds: at,
      percent: (at * 100) / seconds,
      zone: zoneOf(from + (binWidth - 1) / 2, zones),
    }));

  const bands: ZoneBand[] = [];
  let lower = min;
  zones.forEach((zone, index) => {
    const upper = Math.min(zone.upTo ?? max, max);
    if (upper > lower) {
      bands.push({
        zone: index + 1,
        ...(zone.name ? { name: zone.name } : {}),
        from: lower,
        to: upper,
        colour: zoneColour(index + 1, zones.length),
      });
    }
    lower = Math.max(lower, upper);
  });

  const ticks: number[] = [];
  for (let at = min; at <= max + step / 1000; at += step) ticks.push(Math.round(at * 1000) / 1000);

  return {
    min,
    max,
    ticks,
    binWidth,
    bars,
    peakSeconds: Math.max(...bars.map((bar) => bar.seconds)),
    bands,
    seconds,
    maximum,
    average,
  };
}

/** The power zones in watts, from the athlete's zones in % FTP; none without an FTP. */
export function powerZonesInWatts(ftp: number | undefined, zones: PowerZones | undefined): TrainingZones | undefined {
  if (!ftp) return undefined;
  return (zones ?? defaultPowerZones()).map((zone) =>
    zone.upTo === undefined ? { ...zone } : { ...zone, upTo: (zone.upTo * ftp) / 100 },
  );
}

/** The heart rate zones in bpm: the athlete's own, else Friel's of the LTHR; none without either. */
export function heartRateZonesOf(
  zones: HeartRateZones | undefined,
  lthr: number | undefined,
): TrainingZones | undefined {
  return zones ?? (lthr === undefined ? undefined : defaultHeartRateZones(lthr));
}

/** `h:mm:ss`, or `m:ss` under an hour. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

// ---- The ride performance chart -----------------------------------------------------------

export interface ChartBox {
  readonly width: number;
  readonly height: number;
}

/** Room for the axes inside the box. */
const PAD = { left: 40, right: 40, top: 8, bottom: 22 } as const;

export interface Tick {
  readonly at: number;
  readonly label: string;
}

export interface PerformanceChart {
  readonly plot: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly power: string;
  readonly heartRate: string;
  readonly targetPower: string;
  /** The target as a closed area under its steps, for a quiet fill. */
  readonly targetArea: string;
  readonly wattTicks: readonly Tick[];
  readonly bpmTicks: readonly Tick[];
  readonly timeTicks: readonly Tick[];
}

/** A round step for about `count` ticks over `range`: 1, 2 or 5 times a power of ten. */
export function niceStep(range: number, count = 4): number {
  const raw = Math.max(range, 1) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].find((each) => each * power >= raw) ?? 10;
  return step * power;
}

const TIME_STEPS_MIN = [1, 2, 5, 10, 15, 20, 30, 60, 120];

const finite = (values: readonly (number | null)[]): number[] =>
  values.filter((value): value is number => value !== null);

const fixed = (value: number) => Math.round(value * 10) / 10;

/**
 * Lines through the middle of each bucket that has a value; a bucket without one breaks the line.
 * A single value is a dot-long line, so even one bucket shows.
 */
function line(values: readonly (number | null)[], x: (index: number) => number, y: (value: number) => number): string {
  const runs: { readonly index: number; readonly value: number }[][] = [];
  let run: { readonly index: number; readonly value: number }[] = [];
  values.forEach((value, index) => {
    if (value === null) {
      if (run.length) runs.push(run);
      run = [];
    } else {
      run.push({ index, value });
    }
  });
  if (run.length) runs.push(run);
  return runs
    .map((points) => {
      const first = points[0] as { readonly index: number; readonly value: number };
      if (points.length === 1) {
        const top = fixed(y(first.value));
        return `M ${fixed(x(first.index))} ${top} L ${fixed(x(first.index + 1))} ${top}`;
      }
      return points
        .map(({ index, value }, n) => `${n === 0 ? 'M' : 'L'} ${fixed(x(index + 0.5))} ${fixed(y(value))}`)
        .join(' ');
    })
    .join(' ');
}

/** Steps over the whole width of each bucket; a bucket without a target is a gap. */
function steps(values: readonly (number | null)[], x: (index: number) => number, y: (value: number) => number): string {
  let path = '';
  let open = false;
  values.forEach((value, index) => {
    if (value === null) {
      open = false;
      return;
    }
    const top = fixed(y(value));
    path += `${open ? ' L' : `${path ? ' ' : ''}M`} ${fixed(x(index))} ${top} L ${fixed(x(index + 1))} ${top}`;
    open = true;
  });
  return path;
}

/** The area under the target's steps, closed down to the axis, one shape per run without a gap. */
function stepArea(
  values: readonly (number | null)[],
  x: (index: number) => number,
  y: (value: number) => number,
  base: number,
): string {
  const shapes: string[] = [];
  let run: string[] = [];
  let start = 0;
  const close = (end: number) => {
    if (run.length) shapes.push(`M ${fixed(x(start))} ${fixed(base)} ${run.join(' ')} L ${fixed(x(end))} ${fixed(base)} Z`);
    run = [];
  };
  values.forEach((value, index) => {
    if (value === null) {
      close(index);
      return;
    }
    if (!run.length) start = index;
    run.push(`L ${fixed(x(index))} ${fixed(y(value))} L ${fixed(x(index + 1))} ${fixed(y(value))}`);
  });
  close(values.length);
  return shapes.join(' ');
}

/** The chart of the ride so far: power and target on the left axis (W), heart rate on the right (bpm). */
export function performanceChart(series: RideSummary['series'], box: ChartBox): PerformanceChart {
  const plot = {
    x: PAD.left,
    y: PAD.top,
    width: Math.max(1, box.width - PAD.left - PAD.right),
    height: Math.max(1, box.height - PAD.top - PAD.bottom),
  };
  const count = Math.max(series.power.length, series.heartRate.length, series.targetPower.length, 1);
  const x = (index: number) => plot.x + (index / count) * plot.width;

  const watts = [...finite(series.power), ...finite(series.targetPower)];
  const wattStep = niceStep(Math.max(100, ...watts));
  const wattMax = Math.max(wattStep, Math.ceil(Math.max(100, ...watts) / wattStep) * wattStep);
  const yWatts = (value: number) => plot.y + plot.height - (Math.min(value, wattMax) / wattMax) * plot.height;

  const bpm = finite(series.heartRate);
  const low = bpm.length ? Math.min(...bpm) : 80;
  const high = bpm.length ? Math.max(...bpm) : 180;
  const bpmStep = niceStep(Math.max(high - low, 40) + 20);
  const bpmMin = Math.max(0, Math.floor((low - 10) / bpmStep) * bpmStep);
  const bpmMax = Math.max(bpmMin + bpmStep, Math.ceil((high + 10) / bpmStep) * bpmStep);
  const yBpm = (value: number) => plot.y + plot.height - ((value - bpmMin) / (bpmMax - bpmMin)) * plot.height;

  const totalMinutes = (count * series.bucketMs) / 60_000;
  const minutesStep = TIME_STEPS_MIN.find((each) => totalMinutes / each <= 5) ?? 240;
  const timeTicks: Tick[] = [];
  for (let minute = 0; minute <= totalMinutes + 1e-9; minute += minutesStep) {
    timeTicks.push({ at: plot.x + (minute / Math.max(totalMinutes, 1e-9)) * plot.width, label: clock(minute * 60_000) });
  }

  const ticks = (min: number, max: number, step: number, y: (value: number) => number): Tick[] => {
    const out: Tick[] = [];
    for (let value = min; value <= max + 1e-9; value += step) out.push({ at: fixed(y(value)), label: String(value) });
    return out;
  };

  return {
    plot,
    power: line(series.power, x, yWatts),
    heartRate: line(series.heartRate, x, yBpm),
    targetPower: steps(series.targetPower, x, yWatts),
    targetArea: stepArea(series.targetPower, x, yWatts, plot.y + plot.height),
    wattTicks: ticks(0, wattMax, wattStep, yWatts),
    bpmTicks: ticks(bpmMin, bpmMax, bpmStep, yBpm),
    timeTicks: totalMinutes > 0 ? timeTicks : [],
  };
}
