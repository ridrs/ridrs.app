// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workout, WorkoutStep } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { FtpDetector } from './detector.ts';
import { windowOf } from './index.ts';

const step = (id: string, seconds: number, watts: number): WorkoutStep => ({
  kind: 'interval',
  id,
  duration: { kind: 'time', seconds },
  effort: { kind: 'target', primary: { unit: 'watts', start: { low: watts, high: watts } } },
});

/** 1-min steps from 100 W, +20 W, from the start. */
const ramp: Workout = {
  format: 'ridrs-workout',
  version: 1,
  id: 'r',
  name: 'R',
  sport: 'virtual-ride',
  source: { kind: 'user' },
  steps: Array.from({ length: 10 }, (_, i) => step(`${i}`, 60, 100 + 20 * i)),
  test: { kind: 'ftp-ramp', rampFrom: '0' },
};

const WINDOW = { seconds: 10, from: 'ridrs' } as const;

describe('FtpDetector, sustained power', () => {
  it('takes the best mean over seconds in a row with a reading', () => {
    const detector = new FtpDetector('s', 0, { window: WINDOW });
    detector.setRunning(true, 0);
    for (let t = 0; t < 30; t++) detector.setPower(t < 10 ? 200 : 300, t * 1000);
    detector.advance(30_000);
    expect(detector.summary().sustained?.watts).toBe(300);
  });

  it('breaks the run at a second without a reading', () => {
    const detector = new FtpDetector('s', 0, { window: WINDOW });
    detector.setRunning(true, 0);
    for (let t = 0; t < 8; t++) detector.setPower(300, t * 1000);
    detector.setPower(undefined, 8000);
    for (let t = 9; t < 17; t++) detector.setPower(300, t * 1000);
    detector.advance(17_000);
    expect(detector.summary().sustained).toBeUndefined();
  });

  it('does not count paused time', () => {
    const detector = new FtpDetector('s', 0, { window: WINDOW });
    detector.setRunning(true, 0);
    detector.setPower(250, 0);
    detector.setRunning(false, 5000);
    detector.setRunning(true, 60_000);
    detector.advance(64_000);
    expect(detector.summary().sustained).toBeUndefined();
    detector.advance(66_000);
    expect(detector.summary().sustained?.watts).toBe(250);
  });
});

describe('FtpDetector, ramp', () => {
  it('ends in the step before when the rider fell below the target before the step changed', () => {
    const detector = new FtpDetector('s', 0, { workout: ramp, window: WINDOW });
    detector.setRunning(true, 0);
    detector.stepChanged(0, 0);
    detector.setPower(300, 0);
    detector.stepChanged(1, 60_000);
    detector.stepChanged(2, 120_000);
    detector.advance(177_000);
    detector.setPower(50, 177_000);
    detector.advance(178_000);
    detector.stepChanged(3, 180_000);
    detector.advance(181_000);
    expect(detector.summary().ramp?.state).toBe('running');
    detector.advance(182_000);
    const { ramp: result } = detector.summary();
    // Held 57 s of the third step (140 W): 120 W + 20 W × 57 / 60.
    expect(result).toMatchObject({ state: 'ended', step: 3, map: 139, estimate: 104 });
  });

  it('scales the estimate with the intensity', () => {
    const detector = new FtpDetector('s', 0, { workout: ramp, window: WINDOW });
    detector.setRunning(true, 0);
    detector.setIntensity(110);
    detector.stepChanged(0, 0);
    detector.stepChanged(1, 60_000);
    detector.advance(90_000);
    expect(detector.summary().ramp?.map).toBeCloseTo(121, 6);
  });

  it('is a new FTP only above the ride FTP', () => {
    const detector = new FtpDetector('s', 0, { workout: ramp, window: WINDOW });
    detector.setRideFtp(98);
    detector.setRunning(true, 0);
    detector.stepChanged(0, 0);
    detector.stepChanged(1, 60_000);
    detector.stepChanged(2, 120_000);
    detector.setRunning(false, 150_000);
    expect(detector.summary().candidate).toBeUndefined();
    detector.setRideFtp(97);
    expect(detector.summary().candidate).toEqual({ ftp: 98, method: 'ramp', measured: 130 });
  });

  it('switches into a ramp mid-ride without losing sustained power, and keeps an ended result across a cool-down', () => {
    const ordinary: Workout = {
      ...ramp,
      id: 'easy',
      steps: [step('0', 600, 120)],
      test: undefined,
    };
    const detector = new FtpDetector('s', 0, { workout: ordinary, window: WINDOW });
    detector.setRideFtp(90);
    detector.setRunning(true, 0);
    detector.setIntensity(95);
    for (let t = 0; t < 15; t++) detector.setPower(200, t * 1000);
    detector.setWorkout(ramp, 15_000);
    expect(detector.summary().ramp).toEqual({ state: 'before', steps: 10 });
    expect(detector.summary().sustained?.watts).toBe(200);

    detector.stepChanged(0, 15_000);
    detector.stepChanged(1, 75_000);
    detector.stepChanged(2, 135_000);
    detector.advance(165_000);
    // Intensity reset to 100 % on workout switch: 120 W + 20 W × 0.5 = 130 W → 98 W FTP.
    expect(detector.summary().ramp).toMatchObject({
      state: 'running',
      step: 3,
      map: 130,
      estimate: 98,
      target: 140,
    });

    detector.setWorkout(ordinary, 165_000);
    detector.setIntensity(80);
    expect(detector.summary().ramp).toMatchObject({
      state: 'ended',
      step: 3,
      map: 130,
      estimate: 98,
      target: 140,
    });
  });

  it('drops an unstarted ramp when replaced by an ordinary workout', () => {
    const detector = new FtpDetector('s', 0, { workout: ramp, window: WINDOW });
    detector.setRunning(true, 0);
    expect(detector.summary().ramp).toEqual({ state: 'before', steps: 10 });
    detector.setWorkout(undefined, 10_000);
    expect(detector.summary().ramp).toBeUndefined();
  });
});

describe('windowOf', () => {
  it("takes the provider's window within 10–60 min, else ridrs' own", () => {
    expect(windowOf(20, 1800)).toEqual({ seconds: 1800, from: 'provider' });
    expect(windowOf(20, 300)).toEqual({ seconds: 1200, from: 'ridrs' });
    expect(windowOf(30, 7200)).toEqual({ seconds: 1800, from: 'ridrs' });
    expect(windowOf(30, undefined)).toEqual({ seconds: 1800, from: 'ridrs' });
  });
});
