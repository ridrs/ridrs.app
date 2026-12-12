// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  FREEWHEEL_DEFAULTS,
  type FreewheelParams,
} from '../../../plugins/physics-virtual-speed/freewheel.ts';
import { compare, cost, type Metrics } from './metrics.ts';
import {
  type Config,
  DEFAULT_CONFIG,
  KICKR_CORE,
  type Mode,
  type Scenario,
  type ScenarioGroup,
  type Series,
  simulateReal,
  simulateSim,
  type TrainerModel,
} from './model.ts';
import { GROUP_SHARE, SCENARIOS } from './scenarios.ts';

/** The step of the study: 20 ms, twice the app's 10 ms. */
export const STUDY_DT = 0.02;

/** The configuration the app ships for a way of shifting: the defaults of the freewheel option. */
export function shippedConfig(mode: Mode): Config {
  return {
    ...DEFAULT_CONFIG,
    mode,
    freewheel: true,
    params: mode === 1 ? FREEWHEEL_DEFAULTS.appShifting : FREEWHEEL_DEFAULTS.trainerShifting,
    freewheelGradient: FREEWHEEL_DEFAULTS.freewheelGradient,
  };
}

export const OFF = (mode: Mode): Config => ({ ...DEFAULT_CONFIG, mode, freewheel: false });

const realCache = new Map<string, Series>();
export function realOf(scenario: Scenario): Series {
  let series = realCache.get(scenario.id);
  if (!series) {
    series = simulateReal(scenario, STUDY_DT);
    realCache.set(scenario.id, series);
  }
  return series;
}

export interface ScenarioResult {
  readonly scenario: Scenario;
  readonly metrics: Metrics;
  readonly cost: number;
}

export function evaluateScenario(
  scenario: Scenario,
  config: Config,
  trainer: TrainerModel,
): ScenarioResult {
  const metrics = compare(
    realOf(scenario),
    simulateSim(scenario, config, trainer, STUDY_DT),
    scenario,
  );
  return { scenario, metrics, cost: cost(metrics) };
}

/** Which scenarios count: all of them, or without the Amalfi windows (the recording and the synthetic one). */
export type Subset =
  | 'all'
  | 'without-amalfi'
  | 'only-amalfi'
  /** Without the Amalfi windows and without the GPX windows: only what does not come from a road file. */
  | 'without-amalfi-gpx'
  /** Without `coast-top-gear`, the one scenario in which the real road never engages (review of 4728bd4). */
  | 'without-coast-top-gear'
  | 'without-amalfi-coast-top-gear';
const AMALFI: readonly ScenarioGroup[] = ['amalfi-recording', 'amalfi-synthetic'];

export function inSubset(scenario: Scenario, subset: Subset): boolean {
  const amalfi = AMALFI.includes(scenario.group);
  switch (subset) {
    case 'all':
      return true;
    case 'only-amalfi':
      return amalfi;
    case 'without-amalfi':
      return !amalfi;
    case 'without-amalfi-gpx':
      return !amalfi && scenario.group !== 'gpx';
    case 'without-coast-top-gear':
      return scenario.id !== 'coast-top-gear';
    case 'without-amalfi-coast-top-gear':
      return !amalfi && scenario.id !== 'coast-top-gear';
  }
}

/**
 * The total: each group's mean cost (by the scenarios' weights within it), weighted by the group's
 * share, renormalised over the groups present.
 */
export function totalOf(results: readonly ScenarioResult[], subset: Subset = 'all'): number {
  const groups = new Map<ScenarioGroup, { sum: number; weights: number }>();
  for (const r of results) {
    if (!inSubset(r.scenario, subset)) continue;
    const g = groups.get(r.scenario.group) ?? { sum: 0, weights: 0 };
    g.sum += r.scenario.weight * r.cost;
    g.weights += r.scenario.weight;
    groups.set(r.scenario.group, g);
  }
  let sum = 0;
  let shares = 0;
  for (const [group, g] of groups) {
    sum += GROUP_SHARE[group] * (g.sum / g.weights);
    shares += GROUP_SHARE[group];
  }
  return shares === 0 ? 0 : sum / shares;
}

export function evaluate(
  config: Config,
  trainer: TrainerModel,
  scenarios: readonly Scenario[] = SCENARIOS,
): { total: number; results: ScenarioResult[] } {
  const results = scenarios.map((s) => evaluateScenario(s, config, trainer));
  return { total: totalOf(results), results };
}

/** The total of one subset, without keeping the scenarios. */
export function costOf(config: Config, trainer: TrainerModel, subset: Subset = 'all'): number {
  return totalOf(
    SCENARIOS.filter((s) => inSubset(s, subset)).map((s) => evaluateScenario(s, config, trainer)),
    subset,
  );
}

export type Variant = 'mode 1' | 'mode 2' | 'mode 2, inertia emulated';

export interface Costs {
  readonly 'mode 1': number;
  readonly 'mode 2': number;
  readonly 'mode 2, inertia emulated': number;
}

/** The result of one variant for a parameter set (none: the freewheel off). */
export function variantCost(
  variant: Variant,
  params: FreewheelParams | undefined,
  base: TrainerModel = KICKR_CORE,
  subset: Subset = 'all',
  extra: Partial<Config> = {},
): number {
  const mode: Mode = variant === 'mode 1' ? 1 : 2;
  const config: Config = params
    ? { ...DEFAULT_CONFIG, mode, freewheel: true, params, ...extra }
    : { ...OFF(mode), ...extra };
  const inertiaEmulation = variant === 'mode 2, inertia emulated' ? 'ideal' : 'none';
  return costOf(config, { ...base, inertiaEmulation }, subset);
}

/** The three results a parameter set gets: mode 1, mode 2, mode 2 with the trainer emulating inertia. */
export function costsOf(
  params: FreewheelParams | undefined,
  base: TrainerModel = KICKR_CORE,
  subset: Subset = 'all',
  extra: Partial<Config> = {},
): Costs {
  return {
    'mode 1': variantCost('mode 1', params, base, subset, extra),
    'mode 2': variantCost('mode 2', params, base, subset, extra),
    'mode 2, inertia emulated': variantCost(
      'mode 2, inertia emulated',
      params,
      base,
      subset,
      extra,
    ),
  };
}

/** The criteria of "the pedals have caught up" of the sweep (B1b of the review). */
export function criteria(): {
  label: string;
  params: Omit<FreewheelParams, 'rampSeconds' | 'alignmentGain'>;
}[] {
  const out: { label: string; params: Omit<FreewheelParams, 'rampSeconds' | 'alignmentGain'> }[] =
    [];
  const common = { alignmentDeadband: 0.2, powerSmoothing: 1.5 };
  for (const margin of [0, 1.5, 3, 5])
    for (const hysteresis of [0.5, 1.5])
      out.push({
        label: `absolute ${margin} m/s, hysteresis ${hysteresis}`,
        params: {
          ...common,
          engageMargin: margin,
          engageRelative: 0,
          hysteresis,
          hysteresisRelative: 0,
          power: 'ignore',
          powerThreshold: 30,
        },
      });
  for (const relative of [0.1, 0.2, 0.35, 0.5, 0.65])
    for (const hysteresisRelative of [0.05, 0.15])
      out.push({
        label: `relative ${relative * 100} %, hysteresis ${hysteresisRelative * 100} %`,
        params: {
          ...common,
          engageMargin: 0,
          engageRelative: relative,
          hysteresis: 0,
          hysteresisRelative,
          power: 'ignore',
          powerThreshold: 30,
        },
      });
  for (const relative of [0.35, 0.5, 0.65])
    for (const powerThreshold of [30, 60])
      out.push({
        label: `relative ${relative * 100} % and power ${powerThreshold} W`,
        params: {
          ...common,
          engageMargin: 0,
          engageRelative: relative,
          hysteresis: 0,
          hysteresisRelative: 0.1,
          power: 'and',
          powerThreshold,
        },
      });
  // The larger of an absolute and a relative margin: the absolute one alone lets a slow bike
  // never freewheel (below 5 m/s the pedals are never 5 m/s behind).
  for (const margin of [3, 5])
    for (const relative of [0.35, 0.5])
      out.push({
        label: `absolute ${margin} m/s or relative ${relative * 100} % (the larger), hysteresis 1.5 m/s or 5 %`,
        params: {
          ...common,
          engageMargin: margin,
          engageRelative: relative,
          hysteresis: 1.5,
          hysteresisRelative: 0.05,
          power: 'ignore',
          powerThreshold: 30,
        },
      });
  for (const margin of [1.5, 3])
    for (const powerThreshold of [30, 60, 100])
      out.push({
        label: `absolute ${margin} m/s or power ${powerThreshold} W`,
        params: {
          ...common,
          engageMargin: margin,
          engageRelative: 0,
          hysteresis: 0.5,
          hysteresisRelative: 0,
          power: 'or',
          powerThreshold,
        },
      });
  for (const margin of [1.5, 3])
    for (const powerThreshold of [30, 60])
      out.push({
        label: `absolute ${margin} m/s and power ${powerThreshold} W`,
        params: {
          ...common,
          engageMargin: margin,
          engageRelative: 0,
          hysteresis: 0.5,
          hysteresisRelative: 0,
          power: 'and',
          powerThreshold,
        },
      });
  return out;
}

export interface Candidate {
  readonly label: string;
  readonly params: FreewheelParams;
  readonly costs: Costs;
}

export const ALIGNMENTS = [
  { label: 'no alignment', alignmentGain: 0 },
  { label: 'alignment 0.05/s outside a 20 % deadband', alignmentGain: 0.05 },
  { label: 'alignment 0.1/s outside a 20 % deadband', alignmentGain: 0.1 },
  { label: 'alignment 0.3/s outside a 20 % deadband', alignmentGain: 0.3 },
] as const;

export const RAMPS = [0.5, 1.5, 3] as const;

export function* candidates(): Generator<{ label: string; params: FreewheelParams }> {
  for (const criterion of criteria())
    for (const rampSeconds of RAMPS)
      for (const alignment of ALIGNMENTS)
        yield {
          label: `${criterion.label}, ramp ${rampSeconds} s, ${alignment.label}`,
          params: { ...criterion.params, rampSeconds, alignmentGain: alignment.alignmentGain },
        };
}

export function sweep(): Candidate[] {
  const all: Candidate[] = [];
  for (const c of candidates()) all.push({ ...c, costs: costsOf(c.params) });
  return all;
}

/**
 * The result a mode gets: mode 2 is judged by the worse of its two variants of the trainer (with
 * and without the trainer emulating inertia), not by their mean: a set that is only good if the
 * trainer emulates inertia is not good.
 */
export const forMode = (c: Costs, mode: Mode): number =>
  mode === 1 ? c['mode 1'] : Math.max(c['mode 2'], c['mode 2, inertia emulated']);

/** The plausible range of the uncertain trainer parameters (ADR 0135). */
export const UNCERTAIN = Object.freeze({
  brakeMass: [64, 80, 96],
  inertiaMass: [60, 85, 110],
  floorForce: [5, 9, 13],
  latency: [0.1, 0.4, 1],
  telemetryPeriod: [1, 1, 2],
  telemetryLatency: [0.2, 0.4, 0.8],
  kappa: [1.17, 1.218, 1.27],
  /** The brake's calibration (m_K bias) and the jitter of the cadence report: measured 3 % (p1/p99 against its 7 s median), 10 % is three times that. */
  brakeBias: [1, 1.2, 1.4],
  cadenceNoise: [0.01, 0.03, 0.03, 0.1],
});

/** Reproducible draws within the plausible ranges. */
export function drawTrainers(count: number, seed = 20261115): TrainerModel[] {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)] as T;
  return Array.from({ length: count }, () => ({
    ...KICKR_CORE,
    brakeMass: pick(UNCERTAIN.brakeMass),
    inertiaMass: pick(UNCERTAIN.inertiaMass),
    floorForce: pick(UNCERTAIN.floorForce),
    latency: pick(UNCERTAIN.latency),
    telemetryPeriod: pick(UNCERTAIN.telemetryPeriod),
    telemetryLatency: pick(UNCERTAIN.telemetryLatency),
    kappa: pick(UNCERTAIN.kappa),
    brakeBias: pick(UNCERTAIN.brakeBias),
    cadenceNoise: pick(UNCERTAIN.cadenceNoise),
  }));
}

/** The mean total of a set over the nominal trainer and the draws, for a mode. */
export function robustCost(
  params: FreewheelParams,
  mode: Mode,
  draws: readonly TrainerModel[],
): number {
  let sum = 0;
  const trainers = [KICKR_CORE, ...draws];
  for (const t of trainers) sum += forMode(costsOf(params, t), mode);
  return sum / trainers.length;
}

export interface Choice {
  readonly candidate: Candidate;
  /** Mean over the nominal trainer and the draws. */
  readonly robust: number;
  /** The best of the sweep at the nominal trainer. */
  readonly nominalBest: Candidate;
  /** What the pairwise hurdle of the alignment did: the same set without it, if it did not beat it. */
  readonly note: string;
}

const withoutAlignment = (params: FreewheelParams): FreewheelParams => ({
  ...params,
  alignmentGain: 0,
});

/**
 * The choice for a mode. First the constraint of the review (B1): a rider who only keeps
 * pedalling, shifts or loses a cadence report is not to be freewheeled for more than a few percent
 * of the time, at the nominal trainer and in every draw of the uncertain trainer parameters. Of
 * those that pass, the 30 best at the nominal trainer are judged again over the draws and the
 * lowest mean wins. A set with the alignment on has to beat the very same set with the alignment
 * off by 3 % over the draws, or the one without it is taken. Mode 2 is judged by the worse of its
 * two variants.
 */
export function choose(
  ranked: readonly Candidate[],
  mode: Mode,
  draws: readonly TrainerModel[],
): Choice {
  const sorted = [...ranked].sort((x, y) => forMode(x.costs, mode) - forMode(y.costs, mode));
  // Lazily, best first: the check over all the draws is the costly part.
  const allowed: Candidate[] = [];
  for (const c of sorted) {
    if (allowed.length >= 30) break;
    if (limitCycleShare(c.params, mode, draws) <= LIMIT_CYCLE_SHARE) allowed.push(c);
  }
  let best: { candidate: Candidate; robust: number; note: string } | undefined;
  for (const candidate of allowed) {
    let robust = robustCost(candidate.params, mode, draws);
    let chosen = candidate;
    let note = '';
    if (candidate.params.alignmentGain > 0) {
      const twinParams = withoutAlignment(candidate.params);
      const twinRobust = robustCost(twinParams, mode, draws);
      if (robust > 0.97 * twinRobust) {
        chosen = {
          label: `${candidate.label.replace(/, alignment .*$/, '')}, no alignment`,
          params: twinParams,
          costs: costsOf(twinParams),
        };
        robust = twinRobust;
        note = 'the alignment did not beat the same set without it by 3 %';
      }
    }
    if (!best || robust < best.robust) best = { candidate: chosen, robust, note };
  }
  const found = best as { candidate: Candidate; robust: number; note: string };
  return { ...found, nominalBest: sorted[0] as Candidate };
}

/** Scenarios of a rider who only keeps pedalling, shifts or loses a cadence report: no freewheel wanted. */
export const LIMIT_CYCLE_SCENARIOS = [
  'flat-long',
  'flat-long-responding',
  'climb-long',
  'downshift-2',
  'downshift-4',
  'front-shift',
  'dropout-flat',
  'dropout-climb',
  'dropout-flat-70',
  'dropout-climb-90',
  'shift-climb',
] as const;

/** The most of their time any of them may be freewheeling. */
export const LIMIT_CYCLE_SHARE = 0.04;

/** The largest share of time the scenarios above spend freewheeling, at the nominal trainer and in every draw. */
export function limitCycleShare(
  params: FreewheelParams,
  mode: Mode,
  draws: readonly TrainerModel[] = [],
): number {
  let worst = 0;
  const trainers = [KICKR_CORE, ...draws];
  const config: Config = { ...DEFAULT_CONFIG, mode, freewheel: true, params };
  for (const id of LIMIT_CYCLE_SCENARIOS) {
    const scenario = SCENARIOS.find((s) => s.id === id);
    if (!scenario) continue;
    for (const trainer of trainers) {
      for (const variant of variantsOf(mode)) {
        worst = Math.max(
          worst,
          freewheelUse(scenario, config, { ...trainer, inertiaEmulation: variant }).share,
        );
      }
    }
  }
  return worst;
}

/** The trainer's inertia variants a mode is judged on. */
function variantsOf(mode: Mode): readonly ('none' | 'ideal')[] {
  return mode === 1 ? ['none'] : ['none', 'ideal'];
}

/** The share of a scenario's time spent freewheeling, and the rider's work lost into it (kJ). */
export function freewheelUse(
  scenario: Scenario,
  config: Config,
  trainer: TrainerModel = KICKR_CORE,
): { share: number; lostKj: number; atPowerShare: number } {
  const sim = simulateSim(scenario, config, trainer, STUDY_DT);
  let free = 0;
  let freeWithPower = 0;
  let lost = 0;
  let pedalling = 0;
  for (let k = 0; k < sim.freewheel.length; k += 1) {
    if (sim.freewheel[k]) free += 1;
    if ((sim.lostPower[k] as number) > 100) freeWithPower += 1;
    lost += (sim.lostPower[k] as number) * STUDY_DT;
    if ((sim.power[k] as number) + (sim.lostPower[k] as number) > 100) pedalling += 1;
  }
  return {
    share: free / sim.freewheel.length,
    lostKj: lost / 1000,
    atPowerShare: pedalling === 0 ? 0 : freeWithPower / pedalling,
  };
}
