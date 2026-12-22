// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  advanceWithFreewheel,
  alignSpeed,
  FREEWHEEL_DEFAULTS,
  FREEWHEEL_START,
  type FreewheelParams,
  pedalSpeed,
  rampOut,
  stepFreewheel,
} from './freewheel.ts';

const absolute: FreewheelParams = {
  engageMargin: 1,
  engageRelative: 0,
  hysteresis: 0.5,
  hysteresisRelative: 0,
  rampSeconds: 2,
  alignmentGain: 0.2,
  alignmentDeadband: 0,
  power: 'ignore',
  powerThreshold: 30,
  powerSmoothing: 1,
};
const relative: FreewheelParams = {
  ...absolute,
  engageMargin: 0,
  engageRelative: 0.4,
  hysteresis: 0,
  hysteresisRelative: 0.1,
};
const dt = 0.1;
const step = (
  params: FreewheelParams,
  state: Parameters<typeof stepFreewheel>[1],
  virtualSpeed: number,
  pedals: number,
  riderPower = 0,
) => stepFreewheel(params, state, { virtualSpeed, pedalSpeed: pedals, riderPower, dt });
const free = { ...FREEWHEEL_START, state: 'freewheel', load: 0 } as const;

describe('pedalSpeed', () => {
  it('is the cadence times the gear ratio times the circumference', () => {
    expect(pedalSpeed(90, 2, 2.105)).toBeCloseTo(6.315, 6);
    expect(pedalSpeed(0, 4.5, 2.105)).toBe(0);
    expect(pedalSpeed(-5, 4.5, 2.105)).toBe(0);
  });
});

describe('stepFreewheel, an absolute margin', () => {
  it('stays engaged while the pedals keep up, the load fully in', () => {
    expect(step(absolute, FREEWHEEL_START, 10, 10)).toMatchObject({ state: 'engaged', load: 1 });
  });

  it('lets go once the pedals are slower than the margin and the hysteresis allow', () => {
    // 10 m/s, margin 1 and hysteresis 0.5: below 8.5 m/s.
    expect(step(absolute, FREEWHEEL_START, 10, 8.6).state).toBe('engaged');
    expect(step(absolute, FREEWHEEL_START, 10, 8.4)).toMatchObject({ state: 'freewheel', load: 0 });
  });

  it('stays freewheeling between the two thresholds (hysteresis)', () => {
    expect(step(absolute, free, 10, 8.7).state).toBe('freewheel');
    expect(step(absolute, free, 10, 9.1).state).toBe('engaged');
  });

  it('ramps the load back in linearly, and drops it at once when the pedals fall behind', () => {
    let state = step(absolute, free, 10, 10);
    expect(state.load).toBeCloseTo(0.05, 9);
    for (let i = 0; i < 9; i += 1) state = step(absolute, state, 10, 10);
    expect(state.load).toBeCloseTo(0.5, 9);
    expect(step(absolute, { ...FREEWHEEL_START, load: 0.4 }, 10, 3)).toMatchObject({
      state: 'freewheel',
      load: 0,
    });
  });
});

describe('stepFreewheel, a relative margin (the criterion of ridrs shifting)', () => {
  it('scales with the speed: 40 % of 20 m/s are 8 m/s, of 5 m/s only 2', () => {
    // Engaged until the pedals fall below speed - 0.4 speed - 0.1 speed = 0.5 speed.
    expect(step(relative, FREEWHEEL_START, 20, 10.5).state).toBe('engaged');
    expect(step(relative, FREEWHEEL_START, 20, 9.5).state).toBe('freewheel');
    expect(step(relative, FREEWHEEL_START, 5, 2.4).state).toBe('freewheel');
  });
});

describe("stepFreewheel, the rider's power", () => {
  const and: FreewheelParams = { ...relative, power: 'and' };
  const or: FreewheelParams = { ...absolute, power: 'or' };

  it('and: coasting (no power) is freewheeling whatever the pedals do', () => {
    let state: Parameters<typeof stepFreewheel>[1] = FREEWHEEL_START;
    for (let i = 0; i < 30; i += 1) state = step(and, state, 10, 10, 0);
    expect(state.state).toBe('freewheel');
  });

  it('and: pushing and keeping up engages', () => {
    let state: Parameters<typeof stepFreewheel>[1] = free;
    for (let i = 0; i < 30; i += 1) state = step(and, state, 10, 10, 200);
    expect(state.state).toBe('engaged');
  });

  it('or: power alone engages and keeps engaged, though the pedals are slow', () => {
    let state: Parameters<typeof stepFreewheel>[1] = free;
    for (let i = 0; i < 30; i += 1) state = step(or, state, 10, 2, 200);
    expect(state.state).toBe('engaged');
  });
});

describe('alignSpeed', () => {
  it('does nothing without a gain', () => {
    expect(alignSpeed(10, 5, 0, 0.1)).toBe(10);
  });

  it('pulls the speed toward the pedals, never negative', () => {
    expect(alignSpeed(10, 8, 0.2, 0.1)).toBeCloseTo(9.96, 9);
    expect(alignSpeed(0.1, -50, 10, 1)).toBe(0);
  });

  it('only by the part outside a deadband: no phantom energy for a small difference', () => {
    expect(alignSpeed(10, 8.5, 0.2, 0.1, 0.2)).toBe(10 + 0.2 * 0 * 0.1);
    expect(alignSpeed(10, 6, 0.2, 0.1, 0.2)).toBeCloseTo(10 - 0.2 * 2 * 0.1, 9);
  });
});

describe('advanceWithFreewheel', () => {
  const input = {
    speed: 10,
    distance: 0,
    mass: 91,
    wheelPower: 200,
    resistance: 30,
    dt: 0.01,
    cadence: 90,
    ratio: 2.12,
    riderPower: 200,
  };

  it("does not let the rider's power drive the bike while freewheeling", () => {
    const result = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, FREEWHEEL_START, {
      ...input,
      speed: 20,
      cadence: 30,
      resistance: 60,
    });
    expect(result.memory.state).toBe('freewheel');
    expect(result.wheelPower).toBe(0);
    expect(result.acceleration).toBeLessThan(0);
  });

  it('is inactive without a cadence: the power counts and the load ramps back in', () => {
    const result = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, free, {
      ...input,
      cadence: undefined,
    });
    expect(result.memory.state).toBe('engaged');
    expect(result.memory.load).toBeGreaterThan(0);
    expect(result.wheelPower).toBe(200);
  });

  it('takes a cadence of 0 with a power of 100 W and more for a dropout, not a stopped crank', () => {
    const pushing = {
      ...FREEWHEEL_START,
      power: 150,
      cadence: 90,
      ratio: 2.12,
      heldRatio: 2.12,
    } as const;
    const dropout = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, pushing, {
      ...input,
      cadence: 0,
    });
    expect(dropout.memory.state).toBe('engaged');
    expect(dropout.wheelPower).toBe(200);
    const stopped = advanceWithFreewheel(
      relative,
      FREEWHEEL_DEFAULTS,
      { ...FREEWHEEL_START, power: 5, cadence: 90, ratio: 2.12, heldRatio: 2.12 },
      { ...input, cadence: 0, riderPower: 0, wheelPower: 0 },
    );
    expect(stopped.memory.state).toBe('freewheel');
  });
});

describe('advanceWithFreewheel, the dropout and the gear change (second review)', () => {
  const pedalling = { ...FREEWHEEL_START, cadence: 90, ratio: 2, heldRatio: 2, power: 60 };
  const input = {
    speed: 8,
    distance: 0,
    mass: 91,
    wheelPower: 60,
    resistance: 20,
    dt: 0.01,
    cadence: 0,
    ratio: 2,
    riderPower: 60,
  };

  it('takes a cadence of 0 with 60 W after a pedalling cadence for a dropout, not only above 100 W', () => {
    const result = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, pedalling, input);
    expect(result.memory.state).toBe('engaged');
    expect(result.wheelPower).toBe(60);
  });

  it('takes a cadence of 0 with power for a crank starting again when the rider stopped since the last cadence', () => {
    // The KICKR in the Zwift mode reports power 1 - 2 s before the cadence after a coast: the
    // pedals start from a slow flywheel and must not drive the bike yet (hardware ride 2026-11-17).
    const coasted = { ...pedalling, state: 'freewheel', load: 0, stopped: true } as const;
    const result = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, coasted, {
      ...input,
      speed: 18,
      riderPower: 340,
      wheelPower: 340,
    });
    expect(result.memory.state).toBe('freewheel');
    expect(result.wheelPower).toBe(0);
  });

  it('keeps a long dropout a dropout while the power stays', () => {
    let memory = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, pedalling, input).memory;
    for (let i = 0; i < 600; i += 1) {
      memory = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, memory, input).memory;
    }
    expect(memory).toMatchObject({ state: 'engaged', stopped: false });
  });

  it('remembers a stop of the rider until the cadence is back', () => {
    const stop = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, pedalling, {
      ...input,
      riderPower: 0,
      wheelPower: 0,
    });
    expect(stop.memory.stopped).toBe(true);
    const push = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, stop.memory, input);
    expect(push.memory).toMatchObject({ state: 'freewheel', stopped: true });
    const again = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, push.memory, {
      ...input,
      cadence: 85,
    });
    expect(again.memory).toMatchObject({ cadence: 85, stopped: false });
  });

  it('takes it for a stopped crank when the power is gone as well', () => {
    const result = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, pedalling, {
      ...input,
      riderPower: 0,
      wheelPower: 0,
    });
    expect(result.memory.state).toBe('freewheel');
  });

  it('keeps the old ratio for the cadence that still belongs to it after a gear change', () => {
    const held = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, pedalling, {
      ...input,
      cadence: 90,
      ratio: 4,
    });
    expect(held.pedalSpeed).toBeCloseTo(
      pedalSpeed(90, 2, FREEWHEEL_DEFAULTS.wheelCircumference),
      6,
    );
    let memory = held.memory;
    let last = held;
    for (let i = 0; i < 200; i += 1) {
      last = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, memory, {
        ...input,
        cadence: 90,
        ratio: 4,
      });
      memory = last.memory;
    }
    expect(last.pedalSpeed).toBeCloseTo(
      pedalSpeed(90, 4, FREEWHEEL_DEFAULTS.wheelCircumference),
      6,
    );
  });

  it('keeps the ratio from before the first click when several clicks follow within the hold', () => {
    const first = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, pedalling, {
      ...input,
      cadence: 90,
      ratio: 3,
    });
    const second = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, first.memory, {
      ...input,
      cadence: 90,
      ratio: 4,
    });
    const third = advanceWithFreewheel(relative, FREEWHEEL_DEFAULTS, second.memory, {
      ...input,
      cadence: 90,
      ratio: 5,
    });
    for (const result of [first, second, third]) {
      expect(result.pedalSpeed).toBeCloseTo(
        pedalSpeed(90, 2, FREEWHEEL_DEFAULTS.wheelCircumference),
        6,
      );
    }
  });
});

describe('rampOut', () => {
  it('brings the load back over the ramp, as engaged', () => {
    const first = rampOut(absolute, { ...free, power: 3 }, 0.5);
    expect(first).toMatchObject({ state: 'engaged', load: 0.25, power: 3 });
  });
});

describe('the defaults', () => {
  it('are the ones of the study (docs/research/freewheel-parameter-study.md), one set for each way of shifting', () => {
    expect(FREEWHEEL_DEFAULTS.appShifting).toMatchObject({
      engageMargin: 3,
      engageRelative: 0.5,
      hysteresis: 1.5,
      hysteresisRelative: 0.05,
      rampSeconds: 3,
      alignmentGain: 0,
      power: 'ignore',
    });
    expect(FREEWHEEL_DEFAULTS.trainerShifting).toMatchObject({
      engageRelative: 0.5,
      hysteresisRelative: 0.05,
      rampSeconds: 3,
      alignmentGain: 0,
      power: 'ignore',
    });
    expect(FREEWHEEL_DEFAULTS.freewheelGradient).toBe(-0.1);
  });
});
