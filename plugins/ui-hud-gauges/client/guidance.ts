// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ActiveWorkoutStepInfo, GaugeTarget } from './model.ts';

export interface Feedback {
  readonly power: number | undefined;
  readonly cadence: number | undefined;
  readonly erg: boolean;
}

export type WorkoutCue =
  | { action: 'faster' | 'slower'; rpm: GaugeTarget }
  | { action: 'ease' | 'push' | 'nextEffort'; delta: number }
  | { action: 'rampUp' | 'rampDown' | 'nextEffort'; watts: GaugeTarget }
  | { action: 'workoutEnds'; seconds: number }
  | { action: 'onTarget' | 'release' };

/** A change at the seam of two steps, measured from the end of the ramp, never its start. */
export function transitionCue(step: ActiveWorkoutStepInfo): WorkoutCue | undefined {
  const { durationSeconds, elapsedSeconds, end, next } = step;
  if (!step.running || durationSeconds === undefined) return undefined;
  const seconds = durationSeconds - elapsedSeconds;
  // Even a ten-second burst gets most of its time for the effort itself.
  if (seconds <= 0 || seconds > Math.min(10, Math.floor(durationSeconds / 3))) return undefined;
  if (!next) return { action: 'workoutEnds', seconds };
  if (!end.power && next.power) return { action: 'nextEffort', watts: next.power };
  if (end.power && next.power) {
    // Don't promise an exact change for overlapping ranges.
    const delta =
      next.power.low > end.power.high
        ? Math.round(next.power.low) - Math.round(end.power.high)
        : Math.round(next.power.high) - Math.round(end.power.low);
    if (delta && (next.power.low > end.power.high || next.power.high < end.power.low)) {
      return { action: 'nextEffort', delta };
    }
  }
  if (end.power && !next.power) return { action: 'release' };
  return undefined;
}

/** The dial and the coaching line use the same rounded limits. */
export function cadenceCorrection(target: GaugeTarget | undefined, reading: number | undefined) {
  if (!target || reading === undefined) return undefined;
  const rpm = Math.round(reading);
  const tolerance = target.low === target.high ? 2 : 0;
  if (rpm < Math.round(target.low) - tolerance) return 'faster';
  if (rpm > Math.round(target.high) + tolerance) return 'slower';
  return undefined;
}

/** One adjustment at a time. ERG owns watts, the rider always owns cadence. */
export function ridingCue(step: ActiveWorkoutStepInfo, feedback: Feedback): WorkoutCue | undefined {
  if (!step.running) return undefined;
  const { power, cadence } = step.targets;
  const correction = cadenceCorrection(cadence, feedback.cadence);
  if (cadence && correction) return { action: correction, rpm: cadence };
  // The list gives the ramp endpoints. Here the rider needs the target at this second.
  if (power && step.end.power && step.end.power.low !== power.low) {
    return { action: step.end.power.low > power.low ? 'rampUp' : 'rampDown', watts: power };
  }
  if (power && !feedback.erg && feedback.power !== undefined && step.elapsedSeconds >= 3) {
    const watts = Math.round(feedback.power);
    const delta = Math.round(Math.max(power.low, Math.min(watts, power.high))) - watts;
    const tolerance = Math.max(5, Math.round(power.low * 0.03));
    if (Math.abs(delta) > tolerance)
      return { action: delta > 0 ? 'push' : 'ease', delta: Math.round(delta / 5) * 5 };
    return { action: 'onTarget' };
  }
  return undefined;
}
