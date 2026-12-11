// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * FTP from a ride (ADR 0172): finding a ramp test in a workout, the FTP if the rider stopped now
 * (Kuipers), and the FTP of the best sustained power. Pure: no clock, no I/O.
 */

import type { Workout } from '@ridrs/contracts';
import { type TimelineSegment, workoutTimeline } from '../core/timeline.ts';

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

/** The steady target in watts of a timed step, or undefined. */
function steadyWatts(segment: TimelineSegment): number | undefined {
  if (segment.duration.kind !== 'time' || segment.effort.kind !== 'target') return undefined;
  const { unit, start, end } = segment.effort.primary;
  if (unit !== 'watts' || end !== undefined) return undefined;
  return (start.low + start.high) / 2;
}

/**
 * The ramp of a workout whose targets are in watts (a ride's workout is resolved): the longest
 * run of at least five timed steps of the same length (30 s – 3 min) whose steady targets rise by
 * the same amount, give or take 1 W. Undefined without one.
 */
export function rampOf(workout: Workout): Ramp | undefined {
  const segments = workoutTimeline(workout).segments;
  let best: Ramp | undefined;
  let run: RampStep[] = [];
  let length = 0;
  let firstIncrement = 0;

  const close = () => {
    if (run.length >= FTP_TEST.minSteps && run.length > (best?.steps.length ?? 0)) {
      const first = run[0] as RampStep;
      const last = run.at(-1) as RampStep;
      best = {
        firstIndex: first.index,
        stepSeconds: length,
        increment: (last.watts - first.watts) / (run.length - 1),
        steps: run,
      };
    }
  };

  for (const segment of segments) {
    const watts = steadyWatts(segment);
    const seconds = segment.durationSeconds;
    const fits =
      watts !== undefined &&
      seconds >= FTP_TEST.minStepSeconds &&
      seconds <= FTP_TEST.maxStepSeconds;
    if (!fits) {
      close();
      run = [];
      continue;
    }
    const step = { index: segment.index, watts };
    const previous = run.at(-1);
    const increment = previous ? watts - previous.watts : 0;
    const continues =
      previous !== undefined &&
      seconds === length &&
      increment > 0 &&
      (run.length < 2 || Math.abs(increment - firstIncrement) <= FTP_TEST.incrementTolerance);
    if (continues) {
      if (run.length === 1) firstIncrement = increment;
      run.push(step);
      continue;
    }
    close();
    // The step may begin a new run, with the step before it when that one fits.
    run = previous && seconds === length && increment > 0 ? [previous, step] : [step];
    firstIncrement = increment;
    length = seconds;
  }
  close();
  return best;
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
