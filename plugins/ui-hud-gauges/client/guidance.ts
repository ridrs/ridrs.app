// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ActiveWorkoutStepInfo, GaugeTarget } from './model.ts';

export interface Feedback {
  readonly power: number | undefined;
  readonly cadence: number | undefined;
  readonly erg: boolean;
}

export type WorkoutCue =
  | { action: 'faster' | 'slower' | 'holdCadence' | 'cadence' | 'nextCadence'; rpm: GaugeTarget }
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
    const delta = next.power.low > end.power.high
      ? Math.round(next.power.low) - Math.round(end.power.high)
      : Math.round(next.power.high) - Math.round(end.power.low);
    if (delta && (next.power.low > end.power.high || next.power.high < end.power.low)) {
      return { action: 'nextEffort', delta };
    }
  }
  if (next.cadence && (next.cadence.low !== end.cadence?.low || next.cadence.high !== end.cadence?.high)) {
    return { action: 'nextCadence', rpm: next.cadence };
  }
  if (end.power && !next.power) return { action: 'release' };
  return undefined;
}

/** One adjustment at a time. ERG owns watts, the rider always owns cadence. */
export function ridingCue(step: ActiveWorkoutStepInfo, feedback: Feedback): WorkoutCue | undefined {
  if (!step.running) return undefined;
  const { power, cadence } = step.targets;
  if (cadence && feedback.cadence !== undefined) {
    const rpm = Math.round(feedback.cadence);
    const tolerance = cadence.low === cadence.high ? 2 : 0;
    if (rpm < Math.round(cadence.low) - tolerance) return { action: 'faster', rpm: cadence };
    if (rpm > Math.round(cadence.high) + tolerance) return { action: 'slower', rpm: cadence };
  }
  // The list gives the ramp endpoints. Here the rider needs the target at this second.
  if (power && !cadence && step.end.power && step.end.power.low !== power.low) {
    return { action: step.end.power.low > power.low ? 'rampUp' : 'rampDown', watts: power };
  }
  if (power && !feedback.erg && feedback.power !== undefined && step.elapsedSeconds >= 3) {
    const watts = Math.round(feedback.power);
    const delta = Math.round(Math.max(power.low, Math.min(watts, power.high))) - watts;
    const tolerance = Math.max(5, Math.round(power.low * 0.03));
    if (Math.abs(delta) > tolerance) return { action: delta > 0 ? 'push' : 'ease', delta: Math.round(delta / 5) * 5 };
    if (!cadence) return { action: 'onTarget' };
  }
  if (cadence) return { action: feedback.cadence === undefined ? 'cadence' : 'holdCadence', rpm: cadence };
  return undefined;
}
