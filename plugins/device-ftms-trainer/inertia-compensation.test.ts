// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  COMPENSATION_DEFAULTS,
  type CompensationParams,
  compensationGradient,
  filterAcceleration,
} from './inertia-compensation.ts';

const on: CompensationParams = { ...COMPENSATION_DEFAULTS, gain: 1 };
const input = { ratio: 4.545, mass: 91, acceleration: 0.5, roadGradient: -0.05 };

describe('compensationGradient', () => {
  it('is nothing while the option is off (gain 0)', () => {
    expect(compensationGradient({ ...on, gain: 0 }, input)).toBe(0);
  });

  it('adds a load in the hard gear while the speed rises on a descent', () => {
    // The virtual bike's crank inertia in 50x11 is about 2.5 times the flywheel's: 60 % missing,
    // as a gradient 0.6 * a / g = 0.6 * 0.5 / 9.8 = 3 %.
    expect(compensationGradient(on, input)).toBeCloseTo(0.6 * (0.5 / 9.80665), 1);
  });

  it('is never negative: not while the speed falls, not in a gear whose inertia the flywheel has', () => {
    expect(compensationGradient(on, { ...input, acceleration: -1 })).toBe(0);
    expect(compensationGradient(on, { ...input, ratio: 1 })).toBe(0);
  });

  it('fades in smoothly with the descent: nothing on the flat, in between at -2 %, full from -3 %', () => {
    expect(compensationGradient(on, { ...input, roadGradient: 0 })).toBe(0);
    expect(compensationGradient(on, { ...input, roadGradient: 0.05 })).toBe(0);
    const full = compensationGradient(on, { ...input, roadGradient: -0.03 });
    expect(compensationGradient(on, { ...input, roadGradient: -0.02 })).toBeCloseTo(full / 2, 9);
    expect(compensationGradient(on, { ...input, roadGradient: -0.1 })).toBeCloseTo(full, 9);
    // No step: a hair below the start is a hair above nothing.
    expect(compensationGradient(on, { ...input, roadGradient: -0.0101 })).toBeLessThan(full * 0.01);
  });

  it('counts at most the maximum acceleration and the maximum gradient, and scales with the gain', () => {
    expect(compensationGradient(on, { ...input, acceleration: 20 })).toBeCloseTo(
      compensationGradient(on, { ...input, acceleration: on.maximumAcceleration }),
      9,
    );
    expect(
      compensationGradient(
        { ...on, maximumAcceleration: 50, maximum: 0.01 },
        { ...input, acceleration: 20 },
      ),
    ).toBe(0.01);
    const half = compensationGradient({ ...on, gain: 0.5 }, input);
    expect(half).toBeCloseTo(compensationGradient(on, input) / 2, 9);
  });
});

describe('filterAcceleration', () => {
  it('follows with the time constant', () => {
    let value = 0;
    for (let i = 0; i < 100; i += 1) value = filterAcceleration(value, 1, 0.01, 1);
    // One time constant: 63 %.
    expect(value).toBeCloseTo(1 - (1 - 0.01) ** 100, 6);
  });
});
