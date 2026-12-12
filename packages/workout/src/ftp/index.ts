// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * FTP from a ride (ADR 0172, ADR 0173): the ramp of a workout marked as an FTP ramp test, where
 * it starts for an FTP, the FTP if the rider stopped now (Kuipers), and the FTP of the best
 * sustained power. Pure: no clock, no I/O.
 */

import type { Workout, WorkoutInterval, WorkoutStep } from '@ridrs/contracts';
import { workoutTimeline } from '../core/timeline.ts';

export const FTP_TEST = Object.freeze({
  /** FTP = 0.75 × MAP, as Zwift, TrainerRoad, Rouvy and Garmin take it. */
  rampFactor: 0.75,
  /** A ramp has at least this many steps. */
  minSteps: 5,
  /** s: the length of a ramp step (ramp tests use 1 min, Kuipers 2.5 min). */
  minStepSeconds: 30,
  maxStepSeconds: 180,
  /** W: two increments of a ramp may differ this much (targets resolved to whole watts). */
  incrementTolerance: 1,
  /** P(t) ∝ t^-k through 0.95 at 20 min and 1.0 at 60 min: k = ln(1/0.95) / ln 3. */
  sustainedExponent: Math.log(1 / 0.95) / Math.log(3),
  /** The ramp ends after `lowMs` below `lowShare` of the step's target. */
  lowShare: 0.8,
  lowMs: 5000,
  /** The ramp starts at this share of the FTP … */
  startShare: 0.5,
  /** … and no lower than this many steps below the expected MAP (FTP / 0.75) … */
  startStepsBelowMap: 12,
  /** … rounded down to this many watts. */
  startRoundTo: 10,
  /** The estimate is shown once it reaches this share of the ride's FTP … */
  showFromShare: 0.75,
  /** … or, without an FTP, from this ramp step on (1-based). */
  showFromStep: 3,
});

export interface RampStep {
  /** In the unrolled timeline (`workout.step-changed` index). */
  readonly index: number;
  readonly watts: number;
}

export interface Ramp {
  /** The timeline index of the first ramp step. */
  readonly firstIndex: number;
  readonly stepSeconds: number;
  /** W per step, the mean over the ramp. */
  readonly increment: number;
  readonly steps: readonly RampStep[];
}

/** The steady target in watts and the seconds of a timed top-level interval, or undefined. */
function steady(step: WorkoutStep | undefined): { watts: number; seconds: number } | undefined {
  if (step?.kind !== 'interval' || step.duration.kind !== 'time') return undefined;
  if (step.effort.kind !== 'target') return undefined;
  const { unit, start, end } = step.effort.primary;
  if (unit !== 'watts' || end !== undefined) return undefined;
  return { watts: (start.low + start.high) / 2, seconds: step.duration.seconds };
}

interface TestRamp {
  /** Top-level indices of the ramp's steps in `workout.steps`. */
  readonly from: number;
  readonly count: number;
  readonly seconds: number;
  readonly increment: number;
}

/**
 * The ramp of a workout marked as an FTP ramp test (ADR 0173): from the top-level step `rampFrom`
 * on, timed intervals with steady targets in watts of one length (30 s – 3 min) rising by the same
 * watts, give or take 1 W; at least five. Undefined without the mark or without such a run.
 */
function testRamp(workout: Workout): TestRamp | undefined {
  if (workout.test?.kind !== 'ftp-ramp') return undefined;
  const from = workout.steps.findIndex((step) => step.id === workout.test?.rampFrom);
  const first = steady(workout.steps[from]);
  if (from < 0 || !first) return undefined;
  if (first.seconds < FTP_TEST.minStepSeconds || first.seconds > FTP_TEST.maxStepSeconds)
    return undefined;
  let count = 1;
  let increment = 0;
  for (;;) {
    const previous = steady(workout.steps[from + count - 1]);
    const next = steady(workout.steps[from + count]);
    if (!previous || !next || next.seconds !== first.seconds) break;
    const rise = next.watts - previous.watts;
    if (!(rise > 0) || (count > 1 && Math.abs(rise - increment) > FTP_TEST.incrementTolerance))
      break;
    if (count === 1) increment = rise;
    count += 1;
  }
  if (count < FTP_TEST.minSteps) return undefined;
  const last = steady(workout.steps[from + count - 1]) as { watts: number };
  return {
    from,
    count,
    seconds: first.seconds,
    increment: (last.watts - first.watts) / (count - 1),
  };
}

/** Whether a workout marked as a test has the ramp its mark names: for the validation. */
export const hasTestRamp = (workout: Workout): boolean => testRamp(workout) !== undefined;

/**
 * The ramp of a ride's workout (resolved, so its targets are in watts), placed in its unrolled
 * timeline (`workout.step-changed` index). Undefined unless the workout is an FTP ramp test.
 */
export function rampOf(workout: Workout): Ramp | undefined {
  const ramp = testRamp(workout);
  if (!ramp) return undefined;
  const steps = workout.steps.slice(ramp.from, ramp.from + ramp.count);
  const segments = workoutTimeline(workout).segments;
  const firstIndex = segments.findIndex((segment) => segment.stepId === steps[0]?.id);
  if (firstIndex < 0) return undefined;
  return {
    firstIndex,
    stepSeconds: ramp.seconds,
    increment: ramp.increment,
    steps: steps.map((step, offset) => ({
      index: firstIndex + offset,
      watts: (steady(step) as { watts: number }).watts,
    })),
  };
}

/**
 * W: where the ramp starts for an FTP: at half of it, and no lower than 12 steps below the
 * expected MAP (FTP / 0.75), so that a strong rider does not ride long below the warm-up;
 * rounded down to 10 W. Only the slope sets the result; the start sets how long the test lasts.
 */
export function rampStart(ftp: number, increment: number): number {
  const start = Math.max(
    FTP_TEST.startShare * ftp,
    ftp / FTP_TEST.rampFactor - FTP_TEST.startStepsBelowMap * increment,
  );
  return Math.floor(start / FTP_TEST.startRoundTo) * FTP_TEST.startRoundTo;
}

/**
 * The workout with its test ramp started from the FTP (ADR 0173): every ramp step moves by the
 * same watts, so the slope stays. A workout that is no FTP ramp test is returned as it is.
 */
export function startTestRamp(workout: Workout, ftp: number): Workout {
  const ramp = testRamp(workout);
  const first = ramp ? steady(workout.steps[ramp.from]) : undefined;
  if (!ramp || !first) return workout;
  const shift = rampStart(ftp, ramp.increment) - first.watts;
  if (shift === 0) return workout;
  const move = (step: WorkoutInterval): WorkoutInterval => {
    if (step.effort.kind !== 'target') return step;
    const { primary } = step.effort;
    return {
      ...step,
      effort: {
        ...step.effort,
        primary: {
          ...primary,
          start: { low: primary.start.low + shift, high: primary.start.high + shift },
        },
      },
    };
  };
  return {
    ...workout,
    steps: workout.steps.map((step, index) =>
      index >= ramp.from && index < ramp.from + ramp.count && step.kind === 'interval'
        ? move(step)
        : step,
    ),
  };
}

/**
 * Whether the HUD counts the estimate up yet (ADR 0173): the FTP of the first steps says nothing,
 * so from 75 % of the ride's FTP on, or without one from the third ramp step.
 */
export function estimateShown(
  estimate: number,
  step: number,
  rideFtp: number | undefined,
): boolean {
  return rideFtp === undefined
    ? step >= FTP_TEST.showFromStep
    : estimate >= FTP_TEST.showFromShare * rideFtp;
}

export interface RampEstimate {
  /** W, the maximal aerobic power. */
  readonly map: number;
  /** W, 0.75 × MAP rounded. */
  readonly ftp: number;
}

/**
 * Kuipers: MAP = the step before + the increment × the share of the step held, `scale` the
 * intensity the workout is ridden at (1 = as planned). Before the first step counts one increment
 * below it, so the estimate runs from the ramp's first second.
 */
export function rampEstimate(
  ramp: Ramp,
  offset: number,
  secondsInStep: number,
  scale = 1,
): RampEstimate {
  const first = ramp.steps[0]?.watts ?? 0;
  const done =
    offset <= 0
      ? first - ramp.increment
      : (ramp.steps[Math.min(offset, ramp.steps.length) - 1]?.watts ?? first);
  const share = Math.min(Math.max(secondsInStep, 0), ramp.stepSeconds) / ramp.stepSeconds;
  const map = (done + ramp.increment * share) * scale;
  return { map, ftp: Math.round(FTP_TEST.rampFactor * map) };
}

/** The FTP of a best mean power over `seconds`: × (seconds / 1 h)^k, all of it from an hour on. */
export function sustainedFtp(meanWatts: number, seconds: number): number {
  return seconds >= 3600 ? meanWatts : meanWatts * (seconds / 3600) ** FTP_TEST.sustainedExponent;
}
