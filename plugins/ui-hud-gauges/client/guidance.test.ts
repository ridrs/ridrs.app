// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { ridingCue, transitionCue } from './guidance.ts';
import type { ActiveWorkoutStepInfo } from './model.ts';

const targets = { power: { low: 200, high: 220 }, cadence: undefined };
const step: ActiveWorkoutStepInfo = {
  index: 0,
  progress: 0.9,
  elapsedSeconds: 54,
  durationSeconds: 60,
  running: true,
  targets,
  end: targets,
  next: undefined,
};
const feedback = { power: 130, cadence: 80, erg: false };

describe('a single live workout instruction', () => {
  it('coaches to the nearer limit, leaving a quiet band and time to settle', () => {
    expect(ridingCue(step, feedback)).toEqual({ action: 'push', delta: 70 });
    expect(ridingCue(step, { ...feedback, power: 225 })).toEqual({ action: 'onTarget' });
    expect(ridingCue({ ...step, elapsedSeconds: 2 }, feedback)).toBeUndefined();
    expect(ridingCue(step, { ...feedback, power: undefined })).toBeUndefined();
  });

  it('never chases watts in ERG but still coaches the rider’s cadence', () => {
    const erg = { ...feedback, erg: true };
    expect(ridingCue(step, erg)).toBeUndefined();
    const cadence = { low: 90, high: 90 };
    const spin = { ...step, targets: { ...targets, cadence } };
    expect(ridingCue(spin, erg)?.action).toBe('faster');
    for (const rpm of [88, 90, 92, undefined]) {
      expect(ridingCue(spin, { ...erg, cadence: rpm })).toBeUndefined();
      expect(ridingCue(spin, { ...feedback, cadence: rpm, power: 210 })).toEqual({
        action: 'onTarget',
      });
      const ramp = { ...spin, end: { ...targets, power: { low: 250, high: 250 } } };
      expect(ridingCue(ramp, { ...erg, cadence: rpm })).toEqual({
        action: 'rampUp',
        watts: targets.power,
      });
    }
    expect(ridingCue(spin, { ...erg, cadence: 100 })?.action).toBe('slower');
    expect(ridingCue({ ...spin, running: false }, feedback)).toBeUndefined();
  });

  it('uses the end of a ramp and skips identical or overlapping prescriptions', () => {
    const end = { power: { low: 250, high: 250 }, cadence: undefined };
    expect(transitionCue({ ...step, end, next: targets })).toEqual({
      action: 'nextEffort',
      delta: -30,
    });
    expect(transitionCue({ ...step, next: targets })).toBeUndefined();
    expect(
      transitionCue({ ...step, next: { ...targets, power: { low: 215, high: 250 } } }),
    ).toBeUndefined();
    const cadence = { low: 85, high: 95 };
    expect(transitionCue({ ...step, next: { ...targets, cadence } })).toBeUndefined();
  });

  it('does not count down an estimate, a halt or the entire length of a sprint', () => {
    expect(transitionCue({ ...step, durationSeconds: undefined })).toBeUndefined();
    expect(transitionCue({ ...step, running: false })).toBeUndefined();
    expect(transitionCue({ ...step, durationSeconds: 10, elapsedSeconds: 6 })).toBeUndefined();
    expect(transitionCue({ ...step, durationSeconds: 10, elapsedSeconds: 7 })).toEqual({
      action: 'workoutEnds',
      seconds: 3,
    });
  });
});
