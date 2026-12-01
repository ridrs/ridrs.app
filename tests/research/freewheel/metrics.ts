// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Scenario, Series } from './model.ts';

/** What differs between the real road and the simulation in one scenario. */
export interface Metrics {
  /** N·m, RMS of the rider's crank torque, real against simulation. */
  torqueRms: number;
  /** N·m, the largest difference of the 0.25 s means. */
  torquePeak: number;
  /** N·m/s by which the simulation's static load rises faster than the road's (0.25 s windows). */
  jump: number;
  /** rpm, RMS. */
  cadenceRms: number;
  /** km/h, RMS of the virtual speed. */
  speedRms: number;
  /** s, how much later or earlier the pedals take the bike's load, after the rider resumes (not capped: to the end of the scenario at most). */
  engageLag: number;
  /** kJ the rider gave into a crank that did not drive the virtual bike (lost work). */
  lostWork: number;
  /** kJ, the difference of the work the rider does. */
  energy: number;
  /** N·m, how much harder than the road a sudden rise of the load was. */
  surprise: number;
}

function movingMean(x: Float64Array, n: number): Float64Array {
  const out = new Float64Array(x.length);
  let sum = 0;
  for (let i = 0; i < x.length; i += 1) {
    sum += x[i] as number;
    if (i >= n) sum -= x[i - n] as number;
    out[i] = sum / Math.min(i + 1, n);
  }
  return out;
}

function maxRise(x: Float64Array, n: number, dt: number): number {
  let best = 0;
  for (let i = n; i < x.length; i += 1) {
    best = Math.max(best, ((x[i] as number) - (x[i - n] as number)) / (n * dt));
  }
  return best;
}

export const firstEngaged = (s: Series, from: number): number => {
  for (let k = Math.round(from / s.dt); k < s.engaged.length; k += 1) {
    if (s.engaged[k] && (s.power[k] as number) > 20) return k * s.dt;
  }
  return Number.POSITIVE_INFINITY;
};

export function compare(real: Series, sim: Series, scenario: Scenario): Metrics {
  const n = Math.min(real.torque.length, sim.torque.length);
  const dt = real.dt;
  let torqueSq = 0;
  let torqueCount = 0;
  let cadenceSq = 0;
  let speedSq = 0;
  let workReal = 0;
  let workSim = 0;
  let lost = 0;
  for (let k = 0; k < n; k += 1) {
    const tr = real.torque[k] as number;
    const ts = sim.torque[k] as number;
    if (tr > 2 || ts > 2) {
      torqueSq += (ts - tr) ** 2;
      torqueCount += 1;
    }
    cadenceSq += ((sim.cadence[k] as number) - (real.cadence[k] as number)) ** 2;
    speedSq += (((sim.speed[k] as number) - (real.speed[k] as number)) * 3.6) ** 2;
    workReal += (real.power[k] as number) * dt;
    workSim += (sim.power[k] as number) * dt;
    lost += (sim.lostPower[k] as number) * dt;
  }
  const w = Math.round(0.25 / dt);
  const meanReal = movingMean(real.torque, w);
  const meanSim = movingMean(sim.torque, w);
  let torquePeak = 0;
  for (let k = 0; k < n; k += 1) {
    torquePeak = Math.max(torquePeak, Math.abs((meanSim[k] as number) - (meanReal[k] as number)));
  }
  const rise = Math.round(0.5 / dt);
  let surprise = 0;
  for (let k = rise; k < n; k += 1) {
    const sudden = (sim.resist[k] as number) - (sim.resist[k - rise] as number) > 10;
    if (sudden) {
      surprise = Math.max(surprise, (sim.resist[k] as number) - (real.resist[k] as number));
    }
  }
  const jumpSim = maxRise(sim.resist, w, dt);
  const jumpReal = maxRise(real.resist, w, dt);
  let lag = 0;
  for (const resume of scenario.resumes ?? []) {
    const a = firstEngaged(real, resume);
    const b = firstEngaged(sim, resume);
    // Both engage: the difference. The sim engages and the road never does (the pedals cannot catch
    // up with the bike on the road, e.g. the lightest gear at 70 km/h): the sim's time, at most
    // NEVER_CAP, not the rest of the scenario (the review of 4728bd4: a 28 s lag there decided the
    // whole mode-1 result, on one scenario). The road engages and the sim never does: the rest of
    // the scenario.
    const NEVER_CAP = 5;
    if (Number.isFinite(a) && Number.isFinite(b)) {
      lag = Math.max(lag, Math.abs(b - a));
    } else if (Number.isFinite(a)) {
      lag = Math.max(lag, scenario.duration - a);
    } else if (Number.isFinite(b)) {
      lag = Math.max(lag, Math.min(NEVER_CAP, b - resume));
    }
  }
  return {
    torqueRms: Math.sqrt(torqueSq / Math.max(torqueCount, 1)),
    torquePeak,
    jump: Math.max(0, jumpSim - jumpReal),
    cadenceRms: Math.sqrt(cadenceSq / n),
    speedRms: Math.sqrt(speedSq / n),
    engageLag: lag,
    energy: Math.abs(workSim - workReal) / 1000,
    lostWork: lost / 1000,
    surprise: Math.max(0, surprise),
  };
}

/**
 * The cost of one scenario: each metric against what a rider tolerates (the "scale"), weighted by
 * how much it matters. Surprise and the jump of the load carry most: the Amalfi complaint was a
 * sudden hardness, not a slightly wrong average. Then the largest torque error and the speed.
 */
export const COST_SCALES: Readonly<Record<keyof Metrics, { scale: number; weight: number }>> = {
  torqueRms: { scale: 10, weight: 1 },
  torquePeak: { scale: 30, weight: 1.5 },
  jump: { scale: 300, weight: 2 },
  cadenceRms: { scale: 15, weight: 1 },
  speedRms: { scale: 3, weight: 1.5 },
  engageLag: { scale: 1.5, weight: 1.5 },
  energy: { scale: 5, weight: 0.5 },
  lostWork: { scale: 3, weight: 1 },
  surprise: { scale: 25, weight: 3 },
};

export function cost(m: Metrics): number {
  let sum = 0;
  for (const key of Object.keys(COST_SCALES) as (keyof Metrics)[]) {
    const { scale, weight } = COST_SCALES[key];
    // No single metric counts more than 20 scales, so that one runaway value (a time to engage of the whole scenario) cannot decide the whole sweep alone; the cap is rarely reached.
    sum += weight * Math.min(m[key] / scale, 20);
  }
  return sum;
}
