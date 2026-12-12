// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { COMPENSATION_DEFAULTS } from '../../../plugins/device-ftms-trainer/inertia-compensation.ts';
import {
  FREEWHEEL_DEFAULTS,
  type FreewheelParams,
} from '../../../plugins/physics-virtual-speed/freewheel.ts';
import { quantiles, RECORDED_RATIO, simulatedRatios } from './calibration.ts';
import { BIKE, GRAVITY, KICKR_CORE, simulateReal } from './model.ts';
import recordingRatios from './recording-ratios.json' with { type: 'json' };
import { SCENARIOS } from './scenarios.ts';
import {
  costOf,
  drawTrainers,
  evaluateScenario,
  freewheelUse,
  OFF,
  realOf,
  STUDY_DT,
  type Subset,
  shippedConfig,
  variantCost,
} from './study.ts';

/*
 * The regression tests of the freewheel study (ADR 0135): the key scenarios with tolerances, so
 * that a change of the freewheel, the trainer-load formula or the integrator that makes the
 * simulation feel worse than the road shows up. The full sweep and its table are
 * `pnpm exec tsx tests/research/freewheel/run.ts --write` (docs/research/freewheel-parameter-study.md).
 */

/*
 * The cases below that simulate every scenario for several configurations and trainers take one to
 * three seconds alone and several times that while the whole suite runs in parallel: they get this
 * timeout instead of Vitest's 5 s. Each case computes only the variants it asserts on.
 */
const HEAVY = { timeout: 30_000 };

const scenario = (id: string) => {
  const found = SCENARIOS.find((s) => s.id === id);
  if (!found) throw new Error(`no scenario ${id}`);
  return found;
};

describe('the reference simulation of the real road', () => {
  it('holds the steady speed of a power on the flat and on a climb', () => {
    for (const id of ['flat-200', 'climb-8']) {
      const s = scenario(id);
      const real = realOf(s);
      // The power surges around its target: the mean speed is the steady one.
      let sum = 0;
      for (const v of real.speed) sum += v;
      expect(sum / real.speed.length).toBeCloseTo(s.speed0, -0.3);
    }
  });

  it("conserves energy: the rider's work is the gain of kinetic energy plus the losses", () => {
    const s = scenario('standing-start');
    const real = simulateReal(s, STUDY_DT);
    const mass = BIKE.mass + BIKE.wheelInertia;
    let work = 0;
    let dissipated = 0;
    for (let k = 0; k < real.speed.length; k += 1) {
      const v = real.speed[k] as number;
      work += BIKE.efficiency * (real.power[k] as number) * STUDY_DT;
      dissipated +=
        (BIKE.crr * BIKE.mass * GRAVITY + 0.5 * BIKE.airDensity * BIKE.cda * v * v) * v * STUDY_DT;
    }
    const kinetic =
      0.5 * mass * ((real.speed.at(-1) as number) ** 2 - (real.speed[0] as number) ** 2);
    expect(work).toBeGreaterThan(0);
    expect(Math.abs(work - (kinetic + dissipated))).toBeLessThan(0.03 * work);
  });
});

describe('the calibration of mode 1 to the recording', () => {
  const q = quantiles(simulatedRatios(KICKR_CORE));

  it('uses the measured jitter of the cadence report (3 %, never more than 20 %), not a fitted one', () => {
    expect(KICKR_CORE.cadenceNoise).toBeLessThanOrEqual(0.03);
  });

  it('takes the recording from recording-ratios.json (flat 0.56 / 0.82 / 1.04, climbing 0.66 / 0.81 / 0.94, descending 0.44 / 0.88 / 1.53)', () => {
    expect(RECORDED_RATIO.flat[1]).toBeCloseTo(0.82, 1);
    expect(RECORDED_RATIO.descending[2]).toBeGreaterThan(1.4);
  });

  it('reproduces the medians within 0.1 and the lower tails within 0.15', () => {
    for (const cls of ['flat', 'climbing', 'descending'] as const) {
      const [p10, p50] = RECORDED_RATIO[cls];
      expect(Math.abs(q[cls].p50 - p50)).toBeLessThan(0.1);
      expect(Math.abs(q[cls].p10 - p10)).toBeLessThan(0.15);
    }
  });

  it('does NOT reach the upper tails: the known deficiency is pinned, not capped away', () => {
    // The recording's p90 is wider than the model's (flat 0.1, descending 0.45 or more): the study says so.
    for (const cls of ['flat', 'climbing'] as const) {
      expect(RECORDED_RATIO[cls][2] - q[cls].p90).toBeGreaterThan(0);
      expect(RECORDED_RATIO[cls][2] - q[cls].p90).toBeLessThan(0.2);
    }
    expect(RECORDED_RATIO.descending[2] - q.descending.p90).toBeGreaterThan(0.3);
  });
});

describe("the freewheel on the recording's own 1 Hz samples (the limit-cycle check)", () => {
  const samples = recordingRatios as unknown as Record<string, [number, number][]>;
  const letGo = (p: FreewheelParams, v: number) =>
    1 -
    Math.max(p.engageMargin / v, p.engageRelative) -
    Math.max(p.hysteresis / v, p.hysteresisRelative);
  const share = (cls: string, p: FreewheelParams) =>
    (samples[cls] ?? []).filter(([ratio, v]) => ratio >= 0.05 && ratio < letGo(p, Math.max(v, 1)))
      .length / Math.max(1, (samples[cls] ?? []).length);

  // The simulated steady scenarios are held to 4 %; the recording's own samples are not: they are
  // pinned at what they are (ADR 0135 states that mode 1's descending 6.3 % and mode 2's 10.4 %
  // exceed the 4 % bound, which is why mode 1 is experimental and mode 2 provisional).
  it('mode 1 criterion: the share below it (dropouts of the cadence report excluded, as in production) is 3.0, 1.5 and 3.6 %', () => {
    const bounds = { flat: 0.04, climbing: 0.025, descending: 0.045 } as const;
    for (const cls of ['flat', 'climbing', 'descending'] as const) {
      expect(share(cls, FREEWHEEL_DEFAULTS.appShifting)).toBeLessThan(bounds[cls]);
    }
  });
});

describe('a steady rider is not put into the freewheel (the limit cycle of the review)', () => {
  const steady = [
    'flat-long',
    'flat-long-responding',
    'climb-long',
    'downshift-2',
    'downshift-4',
    'front-shift',
    'dropout-flat',
    'dropout-climb',
  ];
  it.each(steady)('%s: at most 4 % of the time, in both ways of shifting', (id) => {
    for (const mode of [1, 2] as const) {
      expect(freewheelUse(scenario(id), shippedConfig(mode)).share).toBeLessThan(0.04);
    }
  });
});

describe('what the option is worth', HEAVY, () => {
  const mode2 = FREEWHEEL_DEFAULTS.trainerShifting;
  it('mode 2: a large gain, also without the Amalfi windows and whether or not the trainer emulates inertia', () => {
    const on = variantCost('mode 2', mode2);
    expect(on).toBeLessThan(0.6 * variantCost('mode 2', undefined));
    expect(variantCost('mode 2, inertia emulated', mode2)).toBeLessThan(
      0.6 * variantCost('mode 2, inertia emulated', undefined),
    );
    expect(on).toBeLessThanOrEqual(4.91 * 1.1);
    const without = variantCost('mode 2', mode2, KICKR_CORE, 'without-amalfi');
    const offWithout = variantCost('mode 2', undefined, KICKR_CORE, 'without-amalfi');
    expect(without).toBeLessThan(0.75 * offWithout);
  });

  it('mode 1: the gain over all scenarios is the Amalfi windows and coast-top-gear; elsewhere it loses (why it is hidden)', () => {
    const cost = (subset: Subset) => ({
      on: variantCost('mode 1', FREEWHEEL_DEFAULTS.appShifting, KICKR_CORE, subset),
      off: variantCost('mode 1', undefined, KICKR_CORE, subset),
    });
    const all = cost('all');
    expect(all.on).toBeLessThan(all.off);
    for (const subset of [
      'without-amalfi',
      'without-amalfi-gpx',
      'without-amalfi-coast-top-gear',
    ] as const) {
      const c = cost(subset);
      expect(c.on, subset).toBeGreaterThan(c.off);
      expect(c.on, subset).toBeLessThan(1.1 * c.off);
    }
  });

  it('mode 2 keeps its gain without any road file and without coast-top-gear', () => {
    for (const subset of ['without-amalfi-gpx', 'without-amalfi-coast-top-gear'] as const) {
      for (const variant of ['mode 2', 'mode 2, inertia emulated'] as const) {
        expect(
          variantCost(variant, mode2, KICKR_CORE, subset),
          `${subset}, ${variant}`,
        ).toBeLessThan(0.75 * variantCost(variant, undefined, KICKR_CORE, subset));
      }
    }
  });

  it("a road that never engages is scored by the sim's own time, at most 5 s (coast-top-gear)", () => {
    const r = evaluateScenario(scenario('coast-top-gear'), OFF(1), KICKR_CORE);
    expect(r.metrics.engageLag).toBeLessThan(1);
  });

  it('a cadence report that drops to 0 while the rider pedals costs mode 2 nothing', () => {
    const on = evaluateScenario(scenario('dropout-flat'), shippedConfig(2), KICKR_CORE).cost;
    const off = evaluateScenario(scenario('dropout-flat'), OFF(2), KICKR_CORE).cost;
    expect(on).toBeLessThan(off + 0.5);
  });

  it('after a coast the lightest-gear resume is better with the option, in both modes', () => {
    for (const mode of [1, 2] as const) {
      const on = evaluateScenario(scenario('coast-top-gear'), shippedConfig(mode), KICKR_CORE).cost;
      const off = evaluateScenario(scenario('coast-top-gear'), OFF(mode), KICKR_CORE).cost;
      expect(on).toBeLessThan(off);
    }
  });

  it('beats "off" in mode 2 whatever the uncertain trainer parameters are', () => {
    for (const trainer of drawTrainers(6)) {
      expect(costOf(shippedConfig(2), trainer)).toBeLessThan(costOf(OFF(2), trainer));
    }
  });
});

describe(
  'the inertia compensation does not make any scenario worse (the reviews of dff4cba and 4728bd4)',
  HEAVY,
  () => {
    // The average over all scenarios hid per-scenario load jumps: the bound is per run. It holds
    // only with the virtual freewheel on (the compensation requires it), over every scenario, the
    // nominal trainer and six draws, with and without inertia emulation.
    const trainers = [KICKR_CORE, ...drawTrainers(6)].flatMap((t) => [
      t,
      { ...t, inertiaEmulation: 'ideal' as const },
    ]);
    it('mode 2 + freewheel: cost +0.1, surprise +3 N·m, jump +15 N·m/s at most, in every run', () => {
      const config = shippedConfig(2);
      const broken: string[] = [];
      for (const trainer of trainers) {
        for (const s of SCENARIOS) {
          const a = evaluateScenario(s, config, trainer);
          const b = evaluateScenario(
            s,
            { ...config, compensation: COMPENSATION_DEFAULTS },
            trainer,
          );
          if (
            b.cost - a.cost >= 0.1 ||
            b.metrics.surprise - a.metrics.surprise >= 3 ||
            b.metrics.jump - a.metrics.jump >= 15
          ) {
            broken.push(s.id);
          }
        }
      }
      expect(broken).toEqual([]);
    });
  },
);
