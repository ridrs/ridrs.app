// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  driveForce,
  type IntegratorResult,
} from '../../../plugins/physics-virtual-speed/integrator.ts';

/*
 * How the app followed the trainer's wheel in mode 2 from ADR 0134 until ADR 0149: the study's
 * "off" variant of mode 2 still models it, so that the results of ADR 0135 stay reproducible. The
 * app itself no longer follows the wheel: its speed always comes from the power and the road.
 */

export interface WheelStep {
  /** Speed and distance of the previous state, m/s and m. */
  readonly speed: number;
  readonly distance: number;
  /** The trainer's own speed at the new state's time, m/s. */
  readonly wheelSpeed: number;
  /** s */
  readonly dt: number;
  /** W, at the new state's time. */
  readonly wheelPower: number;
  /**
   * Seconds left of the ramp onto the wheel speed, after the ride switched to it: the speed
   * closes the gap in that time instead of jumping. Absent or at most `dt`: no ramp.
   */
  readonly rampLeft?: number;
}

/** The time the speed takes to come onto the trainer's wheel speed, when the ride starts following it. */
export const WHEEL_RAMP_SECONDS = 1;

/** m/s^2, the most a ramp onto the wheel's speed pulls at the start: a larger gap takes longer than `WHEEL_RAMP_SECONDS`. */
export const WHEEL_RAMP_ACCELERATION = 2;

/** The time to come onto the wheel's speed from a gap (m/s): a second, or the gap over 2 m/s^2 when that is longer. */
export const wheelRampSeconds = (gap: number): number =>
  Math.max(WHEEL_RAMP_SECONDS, Math.abs(gap) / WHEEL_RAMP_ACCELERATION);

/**
 * One step of a ride whose motion state is the trainer's wheel (ADR 0134): a trainer that shifts
 * and simulates the road by itself has the one real inertia, so the virtual speed is its speed,
 * not an integral of the power. The distance is the trapezoid of the two speeds. Nothing is
 * integrated: the rider's power does not enter, it only shows up in the drive force.
 */
export function followWheel(step: WheelStep): IntegratorResult {
  const ramp = step.rampLeft ?? 0;
  const target = Math.max(0, step.wheelSpeed);
  const speed =
    ramp > step.dt ? Math.max(0, step.speed + ((target - step.speed) * step.dt) / ramp) : target;
  return {
    speed,
    distance: step.distance + ((step.speed + speed) / 2) * step.dt,
    acceleration: (speed - step.speed) / step.dt,
    driveForce: driveForce(step.wheelPower, speed),
  };
}
