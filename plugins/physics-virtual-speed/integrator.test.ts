// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  wheelRampSeconds,
  driveForce,
  followWheel,
  integrate,
  isPedalling,
  isValidGradient,
} from './integrator.ts';

const dt = 0.01;

describe('driveForce', () => {
  it('is P / v above the minimum drive speed', () => {
    expect(driveForce(200, 4)).toBe(50);
  });

  it('is bounded below v_min = 1 m/s: 200 W push with 200 N at standstill', () => {
    expect(driveForce(200, 0)).toBe(200);
    expect(driveForce(200, 0.5)).toBe(200);
    expect(driveForce(200, 1)).toBe(200);
  });
});

describe('integrate (semi-implicit Euler)', () => {
  it('accelerates 85 kg from standstill with 200 W at 200/85 m/s²', () => {
    const next = integrate({ speed: 0, distance: 0, mass: 85, wheelPower: 200, resistance: 0, dt });
    expect(next.acceleration).toBeCloseTo(2.3529, 4);
    expect(next.speed).toBeCloseTo(0.023529, 6);
    // Distance from the new speed.
    expect(next.distance).toBeCloseTo(next.speed * dt, 12);
    expect(next.driveForce).toBe(200);
  });

  it('uses the previous speed for the forces', () => {
    const next = integrate({ speed: 10, distance: 0, mass: 85, wheelPower: 200, resistance: 20, dt });
    expect(next.driveForce).toBe(20);
    expect(next.acceleration).toBeCloseTo(0, 12);
  });

  it('clamps at 0 instead of rolling backwards, and reports the effective acceleration', () => {
    const next = integrate({
      speed: 0.001,
      distance: 100,
      mass: 85,
      wheelPower: 0,
      resistance: 34,
      dt,
    });
    expect(next.speed).toBe(0);
    expect(next.distance).toBe(100);
    expect(next.acceleration).toBeCloseTo(-0.1, 12);
  });

  it('stays at rest without power: no creeping distance', () => {
    let state = { speed: 0, distance: 0 };
    for (let i = 0; i < 1000; i += 1) {
      const next = integrate({ ...state, mass: 85, wheelPower: 0, resistance: 0, dt });
      state = { speed: next.speed, distance: next.distance };
    }
    expect(state).toEqual({ speed: 0, distance: 0 });
  });
});

describe('isValidGradient', () => {
  it('accepts finite gradients within ±30 %', () => {
    for (const gradient of [0, 0.05, -0.05, 0.3, -0.3]) {
      expect(isValidGradient(gradient)).toBe(true);
    }
  });

  it('rejects steeper and non-finite gradients', () => {
    for (const gradient of [0.30001, -0.30001, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isValidGradient(gradient)).toBe(false);
    }
  });
});

describe('integrate on a climb', () => {
  it('keeps a rider without power at rest on 5 % for 10 000 steps ("brakes held")', () => {
    // Gravity of 85 kg on 5 %; rolling resistance is 0 at standstill.
    const gravity = 85 * 9.81 * Math.sin(Math.atan(0.05));
    let state = { speed: 0, distance: 0 };
    for (let i = 0; i < 10_000; i += 1) {
      const next = integrate({ ...state, mass: 85, wheelPower: 0, resistance: gravity, dt });
      state = { speed: next.speed, distance: next.distance };
    }
    expect(state).toEqual({ speed: 0, distance: 0 });
  });

  it('lets a rider without power start rolling downhill', () => {
    const gravity = 85 * 9.81 * Math.sin(Math.atan(-0.05));
    const next = integrate({ speed: 0, distance: 0, mass: 85, wheelPower: 0, resistance: gravity, dt });
    expect(next.speed).toBeGreaterThan(0);
  });
});

describe('isPedalling', () => {
  it('starts with 30 W or 20 rpm, either one alone', () => {
    expect(isPedalling(30, undefined)).toBe(true);
    expect(isPedalling(undefined, 20)).toBe(true);
    expect(isPedalling(0, 90)).toBe(true);
  });

  it('ignores less activity and missing values', () => {
    expect(isPedalling(29, 19)).toBe(false);
    expect(isPedalling(undefined, undefined)).toBe(false);
  });
});

describe('followWheel (the trainer shifts by itself, ADR 0134)', () => {
  it('takes the trainer wheel as the speed and integrates the distance as a trapezoid', () => {
    const next = followWheel({ speed: 8, distance: 100, wheelSpeed: 8.2, wheelPower: 200, dt });
    expect(next.speed).toBe(8.2);
    expect(next.distance).toBeCloseTo(100 + 8.1 * dt, 12);
    expect(next.acceleration).toBeCloseTo(20, 9);
    expect(next.driveForce).toBeCloseTo(200 / 8.2, 9);
  });

  it('never rolls backwards', () => {
    expect(followWheel({ speed: 0.1, distance: 0, wheelSpeed: -1, wheelPower: 0, dt }).speed).toBe(0);
  });
});

describe('followWheel ramp', () => {
  it('closes the gap in about a second instead of jumping', () => {
    let speed = 5;
    let left = 1;
    for (let i = 0; i < 100; i += 1) {
      speed = followWheel({ speed, distance: 0, wheelSpeed: 10, wheelPower: 0, dt, rampLeft: left }).speed;
      left -= dt;
    }
    expect(speed).toBeGreaterThan(9.9);
    const first = followWheel({ speed: 5, distance: 0, wheelSpeed: 10, wheelPower: 0, dt, rampLeft: 1 });
    expect(first.acceleration).toBeLessThanOrEqual(5.0001);
  });
});

describe('wheelRampSeconds', () => {
  it('is a second for small gaps and grows with the gap so that the pull stays about 2 m/s^2', () => {
    expect(wheelRampSeconds(0.5)).toBe(1);
    expect(wheelRampSeconds(2)).toBe(1);
    expect(wheelRampSeconds(4.2)).toBeCloseTo(2.1, 9);
    expect(wheelRampSeconds(-8)).toBe(4);
  });
});

describe('the ramp onto the wheel after a large gap (m5 of the review)', () => {
  it.each([5, 7, 9])('a gap of %i m/s is closed at 2 m/s^2 at the most, step by step', (gap) => {
    let speed = 10;
    let distance = 0;
    const wheelSpeed = 10 - gap;
    let rampLeft = wheelRampSeconds(gap);
    let largest = 0;
    for (let i = 0; i < 2000; i += 1) {
      const next = followWheel({ speed, distance, wheelSpeed, dt: 0.01, wheelPower: 0, rampLeft });
      largest = Math.max(largest, Math.abs(next.speed - speed) / 0.01);
      speed = next.speed;
      distance = next.distance;
      rampLeft = Math.max(0, rampLeft - 0.01);
    }
    expect(largest).toBeLessThan(2.05);
    expect(speed).toBeCloseTo(wheelSpeed, 6);
  });
});
