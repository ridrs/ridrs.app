// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Below `minimumDriveSpeed` the drive force is bounded: 200 W at standstill push with 200 N.
 * A road sample is valid while its gradient is finite and within ±`maximumGradient` (±30 %).
 * A ride starts rolling once the rider pedals: at least `startPower` W or `startCadence` rpm.
 */
export const VIRTUAL_SPEED_DEFAULTS = Object.freeze({
  minimumDriveSpeed: 1,
  maximumGradient: 0.3,
  startPower: 30,
  startCadence: 20,
});

export function isValidGradient(gradient: number): boolean {
  return Number.isFinite(gradient) && Math.abs(gradient) <= VIRTUAL_SPEED_DEFAULTS.maximumGradient;
}

/**
 * Whether the rider pedals significantly: enough power or enough cadence, whichever is measured.
 * Missing values count as no activity.
 */
export function isPedalling(power: number | undefined, cadence: number | undefined): boolean {
  return (
    (power ?? 0) >= VIRTUAL_SPEED_DEFAULTS.startPower ||
    (cadence ?? 0) >= VIRTUAL_SPEED_DEFAULTS.startCadence
  );
}

export interface IntegratorStep {
  /** Speed of the previous state, m/s. */
  readonly speed: number;
  /** Distance of the previous state, m. */
  readonly distance: number;
  /** kg */
  readonly mass: number;
  /** W, at the new state's time. */
  readonly wheelPower: number;
  /** Signed resistance at the previous speed, N. */
  readonly resistance: number;
  /** s */
  readonly dt: number;
}

export interface IntegratorResult {
  readonly speed: number;
  readonly distance: number;
  readonly acceleration: number;
  readonly driveForce: number;
}

/** F = P / v, bounded at standstill so that there is no division by zero or infinite start force. */
export function driveForce(wheelPower: number, speed: number): number {
  return wheelPower / Math.max(speed, VIRTUAL_SPEED_DEFAULTS.minimumDriveSpeed);
}

/**
 * One semi-implicit Euler step: forces from the previous speed, distance from the new one. Speed
 * never becomes negative, so a coasting rider comes to rest and stays there - also on a climb,
 * where gravity would pull backwards ("brakes held"; there is no reverse motion).
 */
export function integrate(step: IntegratorStep): IntegratorResult {
  const force = driveForce(step.wheelPower, step.speed);
  const acceleration = (force - step.resistance) / step.mass;
  const speed = Math.max(0, step.speed + acceleration * step.dt);
  return {
    speed,
    distance: step.distance + speed * step.dt,
    // The effective acceleration, after the clamp.
    acceleration: (speed - step.speed) / step.dt,
    driveForce: force,
  };
}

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
