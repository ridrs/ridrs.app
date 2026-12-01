// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  CIRCUMFERENCE,
  DEFAULT_CONFIG,
  KICKR_CORE,
  RIDER,
  type Scenario,
  simulateSim,
  type TrainerModel,
} from './model.ts';
/*
 * The calibration of the mode-1 simulation to the recording of the Amalfi ride: on the KICKR the
 * fixed 34/14 flywheel dictates the cadence, so the pedal speed in the virtual gear (cadence x
 * ratio x 2.105 m) is only loosely tied to the virtual speed. In the recording, with 100 W and
 * more, pedal speed / virtual speed has these quartile-like values (p10 / p50 / p90). The
 * simulation (mode 1, no freewheel) is tuned with the trainer's brake bias and the rider's power
 * surges until it reproduces them roughly; what is left is reported in the study.
 */
import recordingRatios from './recording-ratios.json' with { type: 'json' };
import { SCENARIOS } from './scenarios.ts';

export type TerrainClass = 'flat' | 'climbing' | 'descending';

const recorded = recordingRatios as unknown as Record<string, [number, number][]>;

const quantileOf = (values: readonly number[], q: number): number => {
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] as number;
};

/**
 * p10 / p50 / p90 of pedal speed over virtual speed at >= 100 W in the SIM part of the recording,
 * computed from `recording-ratios.json` (`extract-recording.py`), not typed in: flat 0.56 / 0.82 /
 * 1.04, climbing 0.66 / 0.81 / 0.94, descending 0.44 / 0.88 / 1.53 at the time of writing.
 */
export const RECORDED_RATIO: Readonly<Record<TerrainClass, readonly [number, number, number]>> =
  Object.freeze(
    Object.fromEntries(
      (['flat', 'climbing', 'descending'] as const).map((cls) => {
        const ratios = (recorded[cls] ?? []).map(([ratio]) => ratio);
        return [cls, [quantileOf(ratios, 0.1), quantileOf(ratios, 0.5), quantileOf(ratios, 0.9)]];
      }),
    ) as unknown as Record<TerrainClass, readonly [number, number, number]>,
  );

const quantile = (sorted: readonly number[], q: number): number =>
  sorted.length === 0
    ? Number.NaN
    : (sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] as number);

const classOf = (gradient: number): TerrainClass | undefined =>
  Math.abs(gradient) < 0.01
    ? 'flat'
    : gradient > 0.02
      ? 'climbing'
      : gradient < -0.02
        ? 'descending'
        : undefined;

/** The ratios the simulation gives, at 1 Hz like the recording (the mean of each second). */
export function simulatedRatios(
  trainer: TrainerModel = KICKR_CORE,
  scenarios: readonly Scenario[] = SCENARIOS.filter((s) => s.group !== 'amalfi-recording'),
  dt = 0.05,
): Record<TerrainClass, number[]> {
  const out: Record<TerrainClass, number[]> = { flat: [], climbing: [], descending: [] };
  for (const scenario of scenarios) {
    const sim = simulateSim(
      scenario,
      { ...DEFAULT_CONFIG, mode: 1, freewheel: false },
      trainer,
      dt,
    );
    const n = Math.round(1 / dt);
    for (let k = 0; k + n < sim.speed.length; k += n) {
      let power = 0;
      let cadence = 0;
      let speed = 0;
      let gear = 0;
      for (let i = k; i < k + n; i += 1) {
        power += sim.power[i] as number;
        cadence += sim.reported[i] as number;
        speed += sim.speed[i] as number;
        gear += sim.gear[i] as number;
      }
      power /= n;
      cadence /= n;
      speed /= n;
      gear /= n;
      if (power < 100 || speed < 1) continue;
      // The road's gradient is not in the series: take it from the scenario at the covered distance.
      const gradient = scenario.gradientAt(distanceAt(sim.speed, k, dt));
      const cls = classOf(gradient);
      if (cls) out[cls].push(((cadence / 60) * gear * CIRCUMFERENCE) / speed);
    }
  }
  return out;
}

function distanceAt(speed: Float64Array, k: number, dt: number): number {
  let d = 0;
  for (let i = 0; i < k; i += 1) d += (speed[i] as number) * dt;
  return d;
}

export interface Quantiles {
  readonly count: number;
  readonly p10: number;
  readonly p50: number;
  readonly p90: number;
}

export function quantiles(ratios: Record<TerrainClass, number[]>): Record<TerrainClass, Quantiles> {
  const result = {} as Record<TerrainClass, Quantiles>;
  for (const cls of ['flat', 'climbing', 'descending'] as const) {
    const sorted = [...ratios[cls]].sort((a, b) => a - b);
    result[cls] = {
      count: sorted.length,
      p10: quantile(sorted, 0.1),
      p50: quantile(sorted, 0.5),
      p90: quantile(sorted, 0.9),
    };
  }
  return result;
}

/** The squared distance of the three quantiles of each class to the recording's; the tails count like the medians. */
export function calibrationError(q: Record<TerrainClass, Quantiles>): number {
  let sum = 0;
  for (const cls of ['flat', 'climbing', 'descending'] as const) {
    const [a, b, c] = RECORDED_RATIO[cls];
    const m = q[cls];
    sum += (m.p10 - a) ** 2 + (m.p50 - b) ** 2 + (m.p90 - c) ** 2;
  }
  return sum;
}

export const CALIBRATED_WITH = { surge: RIDER.surge, brakeBias: KICKR_CORE.brakeBias };
