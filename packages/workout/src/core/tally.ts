// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RideSummary } from '@ridrs/contracts';
import { normalizedPower } from './metrics.ts';

/** The first width of a chart bucket; it doubles whenever the buckets would be more than `MAX_BUCKETS`. */
export const FIRST_BUCKET_MS = 5_000;
export const MAX_BUCKETS = 360;
/** 1 kJ of work is about 1 kcal burnt: 1 / 4.184 kJ per kcal / 0.24 gross efficiency. */
const KCAL_PER_KJ = 1 / (4.184 * 0.24);

/** One running mean of a bucket: its sum over time and the time it covers. */
interface Mean {
  sum: number;
  ms: number;
}

interface Bucket {
  readonly power: Mean;
  readonly heartRate: Mean;
  readonly target: Mean;
}

type Channel = 'power' | 'heartRate' | 'target';

const emptyBucket = (): Bucket => ({
  power: { sum: 0, ms: 0 },
  heartRate: { sum: 0, ms: 0 },
  target: { sum: 0, ms: 0 },
});

const merged = (a: Mean, b: Mean | undefined): Mean => ({
  sum: a.sum + (b?.sum ?? 0),
  ms: a.ms + (b?.ms ?? 0),
});

const meanOf = (mean: Mean): number | null => (mean.ms > 0 ? mean.sum / mean.ms : null);

/**
 * The ride so far, from the values the ride had over its time (ADR 0147). Each value holds from
 * its reading until the next one; `undefined` is no reading (a lost or missing sensor), which
 * counts nowhere, while 0 W is a reading. Time only counts while the ride runs. Pure: the caller
 * says what time it is.
 */
export class RideTally {
  readonly sessionId: string;
  private running = false;
  private at: number;
  private rideMs = 0;

  private power: number | undefined;
  private heartRate: number | undefined;
  private cadence: number | undefined;
  private target: number | undefined;

  private powerMs = 0;
  private powerWorkJ = 0;
  private heartRateMs = 0;
  private pedalledMs = 0;
  private cadenceSum = 0;
  private readonly powerSeconds = new Map<number, number>();
  private readonly heartRateSeconds = new Map<number, number>();

  /** The mean power of each whole second of ride time that had a reading (NP). */
  private readonly seconds: number[] = [];
  /** Each whole second of ride time: its mean power, or `null` when that second had no reading. */
  private readonly secondPowers: (number | null)[] = [];
  /** Whole seconds that had both a power reading and a positive heart rate reading (`Pw:Hr` drift). */
  private readonly pairedSeconds: Array<{ readonly power: number; readonly hr: number }> = [];
  private second: Mean = { sum: 0, ms: 0 };
  private secondHr: Mean = { sum: 0, ms: 0 };
  private secondEnd = 1000;

  private targetedActualJ = 0;
  private targetedExpectedJ = 0;

  private bucketMs = FIRST_BUCKET_MS;
  private readonly buckets: Bucket[] = [];

  private ftp: number | undefined;
  private distance: number | undefined;
  private ascent: number | undefined;
  private skipped = 0;
  private jumps = 0;
  private lastJump: string | undefined;

  jump(from: number, to: number, odometer: number): void {
    const key = `${from}/${to}/${odometer}`;
    if (this.lastJump === key) return;
    this.lastJump = key;
    this.skipped += to - from;
    this.jumps++;
  }

  constructor(
    sessionId: string,
    now: number,
    private readonly observe?: (
      fromMs: number,
      ms: number,
      power: number | undefined,
      target: number | undefined,
      heartRate: number | undefined,
      cadence: number | undefined,
    ) => void,
  ) {
    this.sessionId = sessionId;
    this.at = now;
  }

  /** The ride runs from `now` on, or stands still. */
  setRunning(running: boolean, now: number): void {
    this.advance(now);
    this.running = running;
  }

  setPower(watts: number | undefined, now: number): void {
    this.advance(now);
    this.power = watts;
  }

  setHeartRate(bpm: number | undefined, now: number): void {
    this.advance(now);
    this.heartRate = bpm;
  }

  setCadence(rpm: number | undefined, now: number): void {
    this.advance(now);
    this.cadence = rpm;
  }

  /** The target power set from now on; `undefined` when none is. */
  setTargetPower(watts: number | undefined, now: number): void {
    this.advance(now);
    this.target = watts;
  }

  setFtp(ftp: number | undefined): void {
    this.ftp = ftp;
  }

  /** The odometer (m) and the gradient (rise over run) of the road the ride covered since the last one. */
  setRoad(distance: number, gradient: number): void {
    const covered = this.distance === undefined ? 0 : Math.max(0, distance - this.distance);
    this.ascent =
      (this.ascent ?? 0) + (covered * Math.max(0, gradient)) / Math.sqrt(1 + gradient * gradient);
    this.distance = distance;
  }

  /** Counts the time since the last call for the values held then. */
  advance(now: number): void {
    let left = Math.max(0, now - this.at);
    this.at = Math.max(this.at, now);
    if (!this.running) return;
    while (left > 0) {
      // Up to the end of the current second, and never across a bucket's end.
      const bucketEnd = (Math.floor(this.rideMs / this.bucketMs) + 1) * this.bucketMs;
      const ms = Math.min(left, this.secondEnd - this.rideMs, bucketEnd - this.rideMs);
      this.count(ms);
      left -= ms;
      this.rideMs += ms;
      if (this.rideMs >= this.secondEnd) {
        const secPower = this.second.ms > 0 ? this.second.sum / this.second.ms : null;
        this.secondPowers.push(secPower);
        if (secPower !== null) {
          this.seconds.push(secPower);
          const secHr = this.secondHr.ms > 0 ? this.secondHr.sum / this.secondHr.ms : null;
          if (secHr !== null && secHr > 0) {
            this.pairedSeconds.push({ power: secPower, hr: secHr });
          }
        }
        this.second = { sum: 0, ms: 0 };
        this.secondHr = { sum: 0, ms: 0 };
        this.secondEnd += 1000;
      }
    }
  }

  private count(ms: number): void {
    // A recorded ride needs the same active-time slices at full resolution.
    this.observe?.(this.rideMs, ms, this.power, this.target, this.heartRate, this.cadence);
    const bucket = this.bucketAt(this.rideMs);
    if (this.power !== undefined) {
      this.powerMs += ms;
      this.powerWorkJ += (this.power * ms) / 1000;
      add(this.powerSeconds, Math.round(this.power), ms / 1000);
      this.second.sum += this.power * ms;
      this.second.ms += ms;
      addMean(bucket.power, this.power, ms);
      if (this.target !== undefined && this.target > 0) {
        this.targetedActualJ += (this.power * ms) / 1000;
        this.targetedExpectedJ += (this.target * ms) / 1000;
      }
    }
    if (this.heartRate !== undefined) {
      this.heartRateMs += ms;
      add(this.heartRateSeconds, Math.round(this.heartRate), ms / 1000);
      this.secondHr.sum += this.heartRate * ms;
      this.secondHr.ms += ms;
      addMean(bucket.heartRate, this.heartRate, ms);
    }
    if (this.cadence !== undefined && this.cadence > 0) {
      this.pedalledMs += ms;
      this.cadenceSum += this.cadence * ms;
    }
    if (this.target !== undefined) addMean(bucket.target, this.target, ms);
  }

  /** The bucket of a ride time; two neighbours become one whenever there would be too many. */
  private bucketAt(rideMs: number): Bucket {
    let index = Math.floor(rideMs / this.bucketMs);
    while (index >= MAX_BUCKETS) {
      const pairs: Bucket[] = [];
      for (let i = 0; i < this.buckets.length; i += 2) {
        const a = this.buckets[i] ?? emptyBucket();
        const b = this.buckets[i + 1];
        pairs.push({
          power: merged(a.power, b?.power),
          heartRate: merged(a.heartRate, b?.heartRate),
          target: merged(a.target, b?.target),
        });
      }
      this.buckets.splice(0, this.buckets.length, ...pairs);
      this.bucketMs *= 2;
      index = Math.floor(rideMs / this.bucketMs);
    }
    while (this.buckets.length <= index) this.buckets.push(emptyBucket());
    return this.buckets[index] as Bucket;
  }

  /** The summary as it stands at the last `advance`. */
  summary(): RideSummary {
    const averagePower = this.powerMs > 0 ? (this.powerWorkJ * 1000) / this.powerMs : undefined;
    // The second under way counts once it has a reading, so a short ride has an NP at once.
    const seconds =
      this.second.ms > 0 ? [...this.seconds, this.second.sum / this.second.ms] : this.seconds;
    const np = normalizedPower(seconds);
    const intensityFactor = np !== undefined && this.ftp ? np / this.ftp : undefined;
    const peakPower = peakPowersOf(this.secondPowers);
    const aerobicDecoupling = decouplingOf(this.pairedSeconds);
    const targetCompliance =
      this.targetedExpectedJ > 0
        ? (this.targetedActualJ / this.targetedExpectedJ) * 100
        : undefined;
    const series = (channel: Channel) => this.buckets.map((bucket) => meanOf(bucket[channel]));
    return {
      sessionId: this.sessionId,
      rideTimeMs: this.rideMs,
      ...(this.distance === undefined ? {} : { distance: this.distance }),
      ...(this.ascent === undefined ? {} : { ascent: this.ascent }),
      ...(this.jumps ? { jumps: this.jumps, skipped: this.skipped } : {}),
      ...(this.ftp === undefined ? {} : { ftp: this.ftp }),
      powerSeconds: record(this.powerSeconds),
      heartRateSeconds: record(this.heartRateSeconds),
      ...(averagePower === undefined ? {} : { averagePower }),
      ...(np === undefined ? {} : { normalizedPower: np }),
      ...(intensityFactor === undefined
        ? {}
        : {
            intensityFactor,
            trainingLoad: (this.powerMs / 3_600_000) * intensityFactor ** 2 * 100,
          }),
      ...(this.powerMs > 0 ? { energy: (this.powerWorkJ / 1000) * KCAL_PER_KJ } : {}),
      ...(this.pedalledMs > 0 ? { averageCadence: this.cadenceSum / this.pedalledMs } : {}),
      ...(peakPower === undefined ? {} : { peakPower }),
      ...(aerobicDecoupling === undefined ? {} : { aerobicDecoupling }),
      ...(targetCompliance === undefined ? {} : { targetCompliance }),
      series: {
        bucketMs: this.bucketMs,
        power: series('power'),
        heartRate: series('heartRate'),
        targetPower: series('target'),
      },
    };
  }
}

function rollingPeak(
  values: readonly (number | null)[],
  windowSeconds: number,
): number | undefined {
  let sum = 0;
  let run = 0;
  let best: number | undefined;
  for (let i = 0; i < values.length; i += 1) {
    const current = values[i];
    if (current === null || current === undefined) {
      sum = 0;
      run = 0;
      continue;
    }
    sum += current;
    run += 1;
    if (run > windowSeconds) {
      sum -= values[i - windowSeconds] as number;
    }
    if (run >= windowSeconds) {
      const mean = sum / windowSeconds;
      if (best === undefined || mean > best) best = mean;
    }
  }
  return best;
}

function peakPowersOf(values: readonly (number | null)[]): RideSummary['peakPower'] {
  const s5 = rollingPeak(values, 5);
  const m1 = rollingPeak(values, 60);
  const m5 = rollingPeak(values, 300);
  const m20 = rollingPeak(values, 1200);
  if (s5 === undefined && m1 === undefined && m5 === undefined && m20 === undefined)
    return undefined;
  return {
    ...(s5 === undefined ? {} : { s5 }),
    ...(m1 === undefined ? {} : { m1 }),
    ...(m5 === undefined ? {} : { m5 }),
    ...(m20 === undefined ? {} : { m20 }),
  };
}

const MIN_DECOUPLING_SECONDS = 60;

function decouplingOf(
  paired: readonly { readonly power: number; readonly hr: number }[],
): number | undefined {
  if (paired.length < MIN_DECOUPLING_SECONDS) return undefined;
  const half = Math.floor(paired.length / 2);
  const ef = (slice: readonly { readonly power: number; readonly hr: number }[]) => {
    let p = 0;
    let h = 0;
    for (const s of slice) {
      p += s.power;
      h += s.hr;
    }
    return h > 0 ? p / h : 0;
  };
  const first = ef(paired.slice(0, half));
  const second = ef(paired.slice(paired.length - half));
  return first > 0 ? ((first - second) / first) * 100 : undefined;
}

function add(map: Map<number, number>, key: number, seconds: number): void {
  map.set(key, (map.get(key) ?? 0) + seconds);
}

function addMean(mean: Mean, value: number, ms: number): void {
  mean.sum += value * ms;
  mean.ms += ms;
}

function record(map: ReadonlyMap<number, number>): Record<string, number> {
  return Object.fromEntries(
    [...map].filter(([key]) => key >= 0).map(([key, seconds]) => [String(key), seconds]),
  );
}
