// SPDX-License-Identifier: AGPL-3.0-or-later

/*
 * The descent-pedalling study (ADR 0136): "even in the hardest gear there is hardly any pedal
 * resistance at 30 - 40 km/h downhill; on my real bike with the same gearing I can keep pushing
 * and accelerating up to 50 - 60 km/h". Rebuilt after the review of dff4cba, which showed that the
 * first version measured the wrong things (a speed term that only says who integrates, a binary
 * spin-out penalty, scenarios that started coupled, a rider who always delivers 300 W).
 *
 * What the recording shows (146 s of top-gear pedalling on descents, `descrec.py` of the review):
 * 99 rpm where the gear would give 79 rpm at 45 km/h, with 112 - 138 W, which is 11 N at the
 * flywheel: the brake's floor. On the KICKR in mode 1 the brake sits at its floor below the
 * equilibrium speed, so the virtual gear has no effect and the cadence settles where
 * floor x flywheel speed = power.
 *
 * So: the simulation starts from the recorded state (not coupled), the rider is an effort (a
 * torque he pushes, or the recorded power) and what is measured is what he feels: how tightly the
 * cadence is tied to the gear, the torque he needs for his power, how fast the cadence
 * runs away at a fixed torque, the power he can transfer at a cadence he can hold, and spinning
 * out, each relative to the road.
 */
import type { CompensationParams } from '../../../plugins/device-ftms-trainer/inertia-compensation.ts';
import {
  type Config,
  DEFAULT_CONFIG,
  KICKR_CORE,
  type Mode,
  RIDER,
  type Scenario,
  type Series,
  simulateSim,
  type TrainerModel,
  WHEEL_RADIUS,
} from './model.ts';
import { realOf, STUDY_DT, shippedConfig } from './study.ts';

const gear = (front: number, rear: number): number => front / rear;
const CIRCUMFERENCE = 2.105;
/** rpm of the recorded top-gear descents: the cadence the KICKR settled at. */
export const RECORDED_CADENCE = 99;

/** Pushing: 25 N·m is 207 W at 79 rpm: a rider who "keeps pushing". */
export const PUSH_NEWTON_METRES = 25;

export type Effort =
  | { readonly kind: 'power'; readonly watts: number }
  | { readonly kind: 'torque'; readonly newtonMetres: number };

function descent(
  id: string,
  title: string,
  gradient: number,
  kmh: number,
  steps: readonly (readonly [number, number])[],
  effort: Effort,
  startCadence?: number,
): Scenario {
  return {
    id,
    title,
    group: 'transition',
    weight: 1,
    duration: 30,
    speed0: kmh / 3.6,
    ...(startCadence === undefined ? {} : { startCadence }),
    gradientAt: () => gradient,
    createRider: () => ({
      intent(time) {
        let ratio = (steps[0] as readonly [number, number])[1];
        for (const [at, r] of steps) if (time >= at) ratio = r;
        return effort.kind === 'power'
          ? { pedal: true, power: effort.watts, gear: ratio, surge: false }
          : { pedal: true, power: 1, gear: ratio, torque: effort.newtonMetres };
      },
    }),
  };
}

/**
 * The recorded states (`descrec.py` of the review, the SIM part of the recording, top gear, at 60 W
 * and more, medians): -3.8 % at 45 km/h with 110 W: 98 rpm where the gear gives 78 rpm, 10.4 N at
 * the flywheel (the brake near its floor; the command was -0.9 %); -6.5 % at 60 km/h with 90 W:
 * 98 rpm where the gear gives 105.
 */
export const RECORDED_SCENARIOS: readonly Scenario[] = [
  descent(
    'rec-45-3.8',
    'Recorded state: -3.8 %, 45 km/h, 110 W in 50x11',
    -0.0376,
    45,
    [[0, gear(50, 11)]],
    { kind: 'power', watts: 110 },
    RECORDED_CADENCE,
  ),
  descent(
    'rec-60-6.5',
    'Recorded state: -6.5 %, 60 km/h, 90 W in 50x11',
    -0.065,
    60,
    [[0, gear(50, 11)]],
    { kind: 'power', watts: 90 },
    RECORDED_CADENCE,
  ),
  // A rider who keeps pushing from the recorded state: what is there to push against?
  ...[-0.03, -0.05, -0.08].map((g) =>
    descent(
      `rec-push-${g * 100}%`,
      `${g * 100} %, 45 km/h, pushing ${PUSH_NEWTON_METRES} N·m in 50x11 from the recorded 99 rpm`,
      g,
      45,
      [[0, gear(50, 11)]],
      { kind: 'torque', newtonMetres: PUSH_NEWTON_METRES },
      RECORDED_CADENCE,
    ),
  ),
];

export const DESCENT_SCENARIOS: readonly Scenario[] = [
  ...[-0.03, -0.05, -0.08].flatMap((g) =>
    [30, 40, 50].flatMap((kmh) =>
      [11, 12].map((cog) =>
        descent(
          `push-${g * 100}%-${kmh}-50x${cog}`,
          `${g * 100} %, from ${kmh} km/h, pushing ${PUSH_NEWTON_METRES} N·m in 50x${cog}`,
          g,
          kmh,
          [[0, gear(50, cog)]],
          { kind: 'torque', newtonMetres: PUSH_NEWTON_METRES },
        ),
      ),
    ),
  ),
  descent(
    'push-upshift-5%-35',
    '-5 %, from 35 km/h, pushing 25 N·m, 50x14 then 50x12 then 50x11',
    -0.05,
    35,
    [
      [0, gear(50, 14)],
      [10, gear(50, 12)],
      [20, gear(50, 11)],
    ],
    { kind: 'torque', newtonMetres: PUSH_NEWTON_METRES },
  ),
  descent(
    'push-steady-8%-55',
    '-8 %, 55 km/h, pushing 20 N·m in 50x11',
    -0.08,
    55,
    [[0, gear(50, 11)]],
    {
      kind: 'torque',
      newtonMetres: 20,
    },
  ),
];

export interface DescentMetrics {
  /** rpm, mean cadence from 5 s to 25 s. */
  readonly cadence: number;
  /** pedal speed / virtual speed, mean from 5 s to 25 s (1 on the road: the cadence of the gear). */
  readonly coupling: number;
  /** N·m, the rider's crank torque (at a fixed power: the torque there is to push against), mean from 5 s to 25 s. */
  readonly torque: number;
  /** W, mean from 5 s to 25 s. */
  readonly power: number;
  /** rpm/s, the rise of the cadence from 2 s to 8 s at the rider's torque. */
  readonly rise: number;
  /** W, the power the rider gives at a cadence he can hold (up to 120 rpm), best second. */
  readonly achievable: number;
  /** Share of the time at 130 rpm or more (spinning out). */
  readonly spinOut: number;
  /** N at the flywheel, the force the brake gives at that power (mean power / flywheel speed), the floor if it is at it; NaN on the road. */
  readonly brakeForce: number;
}

const FLYWHEEL_PER_CRANK = (trainer: TrainerModel) => trainer.kappa * (34 / 14) * CIRCUMFERENCE;

export function descentMetrics(
  series: Series,
  trainer: TrainerModel | undefined = undefined,
): DescentMetrics {
  const at = (t: number) => Math.round(t / series.dt);
  const k0 = at(5);
  const k1 = at(25);
  let cadence = 0;
  let coupling = 0;
  let torque = 0;
  let power = 0;
  let n = 0;
  for (let k = k0; k < k1; k += 1) {
    const rpm = series.cadence[k] as number;
    const speed = Math.max(series.speed[k] as number, 0.1);
    cadence += rpm;
    coupling += (rpm / 60) * (series.gear[k] as number) * (CIRCUMFERENCE / speed);
    torque += series.torque[k] as number;
    power += series.power[k] as number;
    n += 1;
  }
  const rise =
    ((series.cadence[at(8)] as number) - (series.cadence[at(2)] as number)) /
      ((at(8) - at(2)) * series.dt) || 0;
  let spin = 0;
  let best = 0;
  const window = Math.round(1 / series.dt);
  let sum = 0;
  let held = 0;
  for (let k = 0; k < series.cadence.length; k += 1) {
    if ((series.cadence[k] as number) >= RIDER.maxCadence) spin += 1;
    const ok = (series.cadence[k] as number) <= 120;
    sum += ok ? (series.power[k] as number) : 0;
    held += ok ? 1 : 0;
    if (k >= window) {
      const j = k - window;
      const wasOk = (series.cadence[j] as number) <= 120;
      sum -= wasOk ? (series.power[j] as number) : 0;
      held -= wasOk ? 1 : 0;
    }
    if (held === window) best = Math.max(best, sum / window);
  }
  const meanPower = power / Math.max(n, 1);
  const meanCadence = cadence / Math.max(n, 1);
  const brakeForce = trainer
    ? meanPower / Math.max((meanCadence / 60) * FLYWHEEL_PER_CRANK(trainer), 0.1)
    : Number.NaN;
  return {
    cadence: meanCadence,
    coupling: coupling / Math.max(n, 1),
    torque: torque / Math.max(n, 1),
    power: meanPower,
    rise,
    achievable: best,
    spinOut: spin / series.cadence.length,
    brakeForce,
  };
}

/**
 * How far a simulated descent is from the road's, in what the rider feels, each term about 1 for
 * "clearly different": the cadence not tied to the gear, the run-away of the cadence at his
 * torque, spinning out.
 */
export function descentDistance(real: DescentMetrics, sim: DescentMetrics): number {
  return (
    Math.abs(sim.coupling - real.coupling) / 0.3 +
    Math.abs(sim.rise - real.rise) / Math.max(Math.abs(real.rise), 1) / 2 +
    Math.abs(sim.spinOut - real.spinOut) / 0.2
  );
}

export interface DescentColumn {
  readonly name: string;
  readonly config: Config;
  readonly trainer: TrainerModel;
}

const off = (mode: Mode): Config => ({ ...DEFAULT_CONFIG, mode, freewheel: false });
export const EMULATED: TrainerModel = { ...KICKR_CORE, inertiaEmulation: 'ideal' };

/** Compensation sweep: mode 2 only, gain x filter x the acceleration bound. */
export const COMPENSATION_SWEEP: readonly CompensationParams[] = [0.5, 1].flatMap((gain) =>
  [1, 2, 3].map((filterSeconds) => ({
    gain,
    filterSeconds,
    flywheelMass: 85,
    maximum: 0.1,
    activeBelowGradient: -0.01,
    fullBelowGradient: -0.03,
    maximumAcceleration: 1.5,
    holdSeconds: 3,
    minimumPower: 30,
    resumeSeconds: 3,
  })),
);

export function columns(compensation?: CompensationParams): DescentColumn[] {
  const withComp = (config: Config, mode: Mode): Config =>
    compensation && mode === 2 ? { ...config, compensation } : config;
  return [
    { name: 'mode 1', config: off(1), trainer: KICKR_CORE },
    { name: 'mode 2', config: withComp(off(2), 2), trainer: KICKR_CORE },
    { name: 'mode 2, inertia emulated', config: withComp(off(2), 2), trainer: EMULATED },
    { name: 'mode 1 + freewheel', config: shippedConfig(1), trainer: KICKR_CORE },
    { name: 'mode 2 + freewheel', config: withComp(shippedConfig(2), 2), trainer: KICKR_CORE },
  ];
}

export interface Row {
  readonly scenario: Scenario;
  readonly real: DescentMetrics;
  readonly sim: DescentMetrics;
}

export function rowsOf(
  column: DescentColumn,
  scenarios: readonly Scenario[] = DESCENT_SCENARIOS,
): Row[] {
  return scenarios.map((scenario) => ({
    scenario,
    real: descentMetrics(realOf(scenario)),
    sim: descentMetrics(
      simulateSim(scenario, column.config, column.trainer, STUDY_DT),
      column.trainer,
    ),
  }));
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
};

export interface Summary {
  readonly coupling: number;
  readonly riseOfRoad: number;
  readonly achievable: number;
  readonly achievableOfRoad: number;
  readonly spinOut: number;
  readonly spinOutRoad: number;
  readonly distance: number;
}

/** Medians (and the mean distance) over the scenarios of a column. */
export function summarise(rows: readonly Row[]): Summary {
  return {
    coupling: median(rows.map((r) => r.sim.coupling)),
    riseOfRoad: median(
      rows.map(
        (r) => (r.sim.rise / Math.max(Math.abs(r.real.rise), 0.5)) * Math.sign(r.real.rise || 1),
      ),
    ),
    achievable: median(rows.map((r) => r.sim.achievable)),
    achievableOfRoad: median(rows.map((r) => r.sim.achievable / Math.max(r.real.achievable, 1))),
    spinOut: rows.reduce((s, r) => s + r.sim.spinOut, 0) / rows.length,
    spinOutRoad: rows.reduce((s, r) => s + r.real.spinOut, 0) / rows.length,
    distance: rows.reduce((s, r) => s + descentDistance(r.real, r.sim), 0) / rows.length,
  };
}

export { WHEEL_RADIUS };
