// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workout, WorkoutStep } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { validateWorkout } from '../core/validate.ts';
import {
  estimateShown,
  FTP_TEST,
  rampEstimate,
  rampOf,
  rampStart,
  startTestRamp,
  sustainedFtp,
} from './index.ts';

const watts = (id: string, seconds: number, value: number): WorkoutStep => ({
  kind: 'interval',
  id,
  duration: { kind: 'time', seconds },
  effort: { kind: 'target', primary: { unit: 'watts', start: { low: value, high: value } } },
});

const workoutOf = (steps: readonly WorkoutStep[]): Workout => ({
  format: 'ridrs-workout',
  version: 1,
  id: 'w',
  name: 'W',
  sport: 'virtual-ride',
  source: { kind: 'user' },
  steps: [...steps],
});

/** A workout marked as an FTP ramp test whose ramp begins at the step `rampFrom` (ADR 0173). */
const testOf = (steps: readonly WorkoutStep[], rampFrom = '0'): Workout => ({
  ...workoutOf(steps),
  test: { kind: 'ftp-ramp', rampFrom },
});

/** Zwift's ramp: 5 min warm-up, then 1-min steps from 100 W, +20 W. */
const zwift = testOf(
  [
    watts('warm', 300, 90),
    ...Array.from({ length: 30 }, (_, i) => watts(`r${i}`, 60, 100 + 20 * i)),
  ],
  'r0',
);

describe('rampOf', () => {
  it("finds Zwift's ramp after the warm-up", () => {
    const ramp = rampOf(zwift);
    expect(ramp).toMatchObject({ firstIndex: 1, stepSeconds: 60, increment: 20 });
    expect(ramp?.steps).toHaveLength(30);
    expect(ramp?.steps[0]).toEqual({ index: 1, watts: 100 });
  });

  it('takes the increment of steps rounded to whole watts', () => {
    const steps = Array.from({ length: 10 }, (_, i) =>
      watts(`r${i}`, 60, Math.round(245 * (0.5 + 0.06 * i))),
    );
    const ramp = rampOf(testOf(steps, 'r0'));
    expect(ramp?.steps).toHaveLength(10);
    expect(ramp?.increment).toBeCloseTo((Math.round(245 * 1.04) - 123) / 9, 6);
  });

  it('places the ramp in the unrolled timeline, after a repeat', () => {
    const repeat: WorkoutStep = {
      kind: 'repeat',
      id: 'rep',
      until: { kind: 'count', reps: 2 },
      steps: [watts('a', 60, 100)],
    };
    const ramp = rampOf(
      testOf(
        [repeat, ...Array.from({ length: 5 }, (_, i) => watts(`r${i}`, 120, 150 + 25 * i))],
        'r0',
      ),
    );
    expect(ramp).toMatchObject({ firstIndex: 2, stepSeconds: 120, increment: 25 });
  });

  it('needs five steps of the same length rising by the same amount', () => {
    expect(
      rampOf(testOf([100, 120, 140, 160].map((w, i) => watts(`${i}`, 60, w)))),
    ).toBeUndefined();
    expect(
      rampOf(testOf([150, 170, 200, 210, 260].map((w, i) => watts(`${i}`, 60, w)))),
    ).toBeUndefined();
    expect(
      rampOf(testOf([100, 120, 140, 160, 180].map((w, i) => watts(`${i}`, i === 2 ? 90 : 60, w)))),
    ).toBeUndefined();
    // Steps of 10 s are no ramp test, nor are steps of 5 min.
    expect(
      rampOf(testOf([100, 120, 140, 160, 180].map((w, i) => watts(`${i}`, 10, w)))),
    ).toBeUndefined();
    expect(
      rampOf(testOf([100, 120, 140, 160, 180].map((w, i) => watts(`${i}`, 300, w)))),
    ).toBeUndefined();
  });

  it('reads only targets in watts', () => {
    const percent: WorkoutStep[] = Array.from({ length: 6 }, (_, i) => ({
      kind: 'interval',
      id: `${i}`,
      duration: { kind: 'time', seconds: 60 },
      effort: {
        kind: 'target',
        primary: { unit: 'percent-ftp', start: { low: 50 + 6 * i, high: 50 + 6 * i } },
      },
    }));
    expect(rampOf(testOf(percent))).toBeUndefined();
  });
});

describe('the mark of the test (ADR 0173)', () => {
  const stairs = Array.from({ length: 8 }, (_, i) => watts(`${i}`, 60, 100 + 20 * i));

  it('a staircase without the mark is no ramp', () => {
    expect(rampOf(workoutOf(stairs))).toBeUndefined();
  });

  it('the ramp runs from the marked step while the steps rise alike', () => {
    const ramp = rampOf(testOf([...stairs, watts('cool', 600, 100)], '2'));
    expect(ramp).toMatchObject({ firstIndex: 2, increment: 20 });
    expect(ramp?.steps.map((step) => step.watts)).toEqual([140, 160, 180, 200, 220, 240]);
  });

  it('a mark without its ramp fails the validation', () => {
    expect(validateWorkout(testOf(stairs, '5')).map((d) => d.code)).toEqual(['test-ramp-missing']);
    expect(validateWorkout(testOf(stairs, '0'))).toEqual([]);
  });
});

describe('rampStart and startTestRamp', () => {
  it('starts at half the FTP, no lower than 12 steps below the expected MAP, in 10 W', () => {
    expect(rampStart(180, 20)).toBe(90);
    expect(rampStart(245, 20)).toBe(120);
    expect(rampStart(400, 20)).toBe(290);
  });

  it('moves every ramp step by the same watts and leaves the others', () => {
    const workout = testOf(
      [
        watts('warm', 300, 90),
        ...Array.from({ length: 6 }, (_, i) => watts(`r${i}`, 60, 100 + 20 * i)),
      ],
      'r0',
    );
    const started = startTestRamp(workout, 400);
    expect(rampOf(started)?.steps.map((step) => step.watts)).toEqual([
      290, 310, 330, 350, 370, 390,
    ]);
    expect(started.steps[0]).toEqual(workout.steps[0]);
    expect(startTestRamp(workoutOf(workout.steps), 400)).toEqual(workoutOf(workout.steps));
  });
});

describe('estimateShown', () => {
  it('from 75 % of the ride FTP, or without one from the third step', () => {
    expect(estimateShown(104, 1, 140)).toBe(false);
    expect(estimateShown(105, 1, 140)).toBe(true);
    expect(estimateShown(90, 2, undefined)).toBe(false);
    expect(estimateShown(90, 3, undefined)).toBe(true);
  });
});

describe('rampEstimate (Kuipers)', () => {
  const ramp = rampOf(zwift);
  if (!ramp) throw new Error('Expected a ramp');

  it('adds the share of the step held to the step before', () => {
    // 30 s into the 12th step (320 W): 300 W + 20 W × 0.5.
    expect(rampEstimate(ramp, 11, 30)).toEqual({ map: 310, ftp: 233 });
  });

  it('counts one increment below the first step before it', () => {
    expect(rampEstimate(ramp, 0, 0)).toEqual({ map: 80, ftp: 60 });
    expect(rampEstimate(ramp, 0, 60)).toEqual({ map: 100, ftp: 75 });
  });

  it('never counts more than the whole step', () => {
    expect(rampEstimate(ramp, 3, 90)).toEqual(rampEstimate(ramp, 3, 60));
  });

  it('scales with the intensity the rider rides at', () => {
    expect(rampEstimate(ramp, 11, 30, 1.1).map).toBeCloseTo(341, 6);
  });
});

describe('sustainedFtp', () => {
  it('is 0.95 of 20 minutes, 0.968 of 30 minutes and all of an hour', () => {
    expect(sustainedFtp(300, 1200)).toBeCloseTo(285, 0);
    expect(sustainedFtp(300, 1800) / 300).toBeCloseTo(0.968, 3);
    expect(sustainedFtp(300, 3600)).toBe(300);
    expect(sustainedFtp(300, 7200)).toBe(300);
  });

  it('uses the factor of the ramp', () => {
    expect(FTP_TEST.rampFactor).toBe(0.75);
  });
});
