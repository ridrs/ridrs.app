// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { CATCH_UP_DEFAULTS, catchUpGap, catchUpGradient, pedalling } from './catch-up.ts';

describe('the catch-up assist (ADR 0137)', () => {
  // 100 rpm in a ratio of 3.85: 13.5 m/s at the pedals.
  const pedals = { cadence: 100, power: 150, ratio: 3.85 };

  it('measures how far the pedals are behind the bike', () => {
    expect(catchUpGap(CATCH_UP_DEFAULTS, { ...pedals, speed: 15 })).toBeCloseTo(1 - 13.508 / 15, 3);
  });

  it('finds no gap when the pedals are ahead of the bike', () => {
    expect(catchUpGap(CATCH_UP_DEFAULTS, { ...pedals, speed: 12 })).toBe(0);
  });

  it('finds no gap without a speed or a gear', () => {
    expect(catchUpGap(CATCH_UP_DEFAULTS, { ...pedals, speed: 0 })).toBe(0);
    expect(catchUpGap(CATCH_UP_DEFAULTS, { ...pedals, ratio: 0, speed: 15 })).toBe(0);
  });

  it('adds in proportion to the gap, at most 4 %', () => {
    expect(catchUpGradient(CATCH_UP_DEFAULTS, 0.06)).toBeCloseTo(0.03, 6);
    expect(catchUpGradient(CATCH_UP_DEFAULTS, 0.5)).toBe(0.04);
  });

  it('adds nothing once the pedals are within 3 % of the bike', () => {
    expect(catchUpGradient(CATCH_UP_DEFAULTS, 0.03)).toBe(0);
    expect(catchUpGradient(CATCH_UP_DEFAULTS, 0)).toBe(0);
  });

  it('counts the rider as pedalling only with cadence and power', () => {
    expect(pedalling(CATCH_UP_DEFAULTS, { ...pedals, speed: 15 })).toBe(true);
    expect(pedalling(CATCH_UP_DEFAULTS, { ...pedals, cadence: 30, speed: 15 })).toBe(false);
    expect(pedalling(CATCH_UP_DEFAULTS, { ...pedals, power: 10, speed: 15 })).toBe(false);
  });
});
