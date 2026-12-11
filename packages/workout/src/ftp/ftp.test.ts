// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workout, WorkoutStep } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { FTP_TEST, rampEstimate, rampOf, sustainedFtp } from './index.ts';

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

/** Zwift's ramp: 5 min warm-up, then 1-min steps from 100 W, +20 W. */
const zwift = workoutOf([
  watts('warm', 300, 90),
  ...Array.from({ length: 30 }, (_, i) => watts(`r${i}`, 60, 100 + 20 * i)),
]);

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
    const ramp = rampOf(workoutOf(steps));
    expect(ramp?.steps).toHaveLength(10);
    expect(ramp?.increment).toBeCloseTo((Math.round(245 * 1.04) - 123) / 9, 6);
  });

  it('finds a ramp inside repeats, by the unrolled timeline', () => {
    const repeat: WorkoutStep = {
      kind: 'repeat',
      id: 'rep',
      until: { kind: 'count', reps: 2 },
      steps: [watts('a', 60, 100)],
    };
    const ramp = rampOf(
      workoutOf([
        repeat,
        ...Array.from({ length: 5 }, (_, i) => watts(`r${i}`, 120, 150 + 25 * i)),
      ]),
    );
    expect(ramp).toMatchObject({ firstIndex: 2, stepSeconds: 120, increment: 25 });
  });

  it('needs five steps of the same length rising by the same amount', () => {
    expect(
      rampOf(workoutOf([100, 120, 140, 160].map((w, i) => watts(`${i}`, 60, w)))),
    ).toBeUndefined();
    expect(
      rampOf(workoutOf([150, 170, 200, 210, 260].map((w, i) => watts(`${i}`, 60, w)))),
    ).toBeUndefined();
    expect(
      rampOf(
        workoutOf([100, 120, 140, 160, 180].map((w, i) => watts(`${i}`, i === 2 ? 90 : 60, w))),
      ),
    ).toBeUndefined();
    // Steps of 10 s are no ramp test, nor are steps of 5 min.
    expect(
      rampOf(workoutOf([100, 120, 140, 160, 180].map((w, i) => watts(`${i}`, 10, w)))),
    ).toBeUndefined();
    expect(
      rampOf(workoutOf([100, 120, 140, 160, 180].map((w, i) => watts(`${i}`, 300, w)))),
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
    expect(rampOf(workoutOf(percent))).toBeUndefined();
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
