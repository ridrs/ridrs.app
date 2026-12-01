// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The inertia compensation (ADR 0136), for the trainer shifting itself (mode 2) only: a trainer's
 * flywheel has less inertia at the crank than the virtual bike has in a hard gear (on the KICKR
 * about 40 % of the road's in the top gear), so on a descent the legs spin it up 2 - 3 times
 * faster than they would the real bike: "I run out of gears". The compensation adds, while the
 * rider accelerates the virtual bike, the load that the missing inertia would have given, as a
 * part of the gradient sent. The brake cannot push, so it is never negative.
 *
 * Mode 1 has no compensation: there the virtual acceleration includes gravity, and the force the
 * missing inertia would need is below the brake's floor on a descent; the study found it inert at
 * best and too hard in 6 of 20 descents.
 *
 * The plugin (from the acceleration of the physics) and the study of the parameters both call
 * these functions.
 */

export interface CompensationParams {
  /** 0: off; 1: the full missing inertia. */
  readonly gain: number;
  /** s, time constant of the filter of the acceleration (the app sees it at 1 Hz, late). */
  readonly filterSeconds: number;
  /** kg-equivalent of the flywheel at its own speed (the KICKR CORE: 80 - 90). */
  readonly flywheelMass: number;
  /** The most the compensation adds to the gradient. */
  readonly maximum: number;
  /**
   * The road's gradient from which the compensation starts to count (weight 0 there) and from
   * which it counts fully (`fullBelowGradient`). A rider's speed trends up only on a descent; on the
   * flat the acceleration is a rectified surge and would add a bias. A linear weight in between
   * avoids a step at the edge.
   */
  readonly activeBelowGradient: number;
  readonly fullBelowGradient: number;
  /** m/s², the acceleration counts at most this much (a shift's jump of the virtual speed is no acceleration of the crank). */
  readonly maximumAcceleration: number;
  /** s, after a change of the virtual gear the acceleration is not counted (and the filter is reset). */
  readonly holdSeconds: number;
  /**
   * W at the wheel from which the rider counts as pedalling and engaged. Below it (coasting, a
   * stopped crank, the freewheel) the acceleration is not the rider's and the filter is reset.
   */
  readonly minimumPower: number;
  /** s the rider must have been pedalling engaged before the acceleration counts again (the virtual speed is taken over from the trainer on resuming). */
  readonly resumeSeconds: number;
}

/** The parameters while the option is on: half the missing inertia (a hedge against a trainer that emulates it), a 2 s filter. */
export const COMPENSATION_DEFAULTS: CompensationParams = Object.freeze({
  gain: 0.5,
  filterSeconds: 2,
  flywheelMass: 85,
  maximum: 0.1,
  activeBelowGradient: -0.01,
  fullBelowGradient: -0.03,
  maximumAcceleration: 1.5,
  holdSeconds: 3,
  minimumPower: 30,
  resumeSeconds: 3,
});

const GRAVITY = 9.80665;
const WHEEL_RADIUS = 2.105 / (2 * Math.PI);
/** The flywheel's turns per crank turn on the real gear 34/14 and its calibration (investigation). */
const FLYWHEEL_PER_CRANK = 1.218 * (34 / 14);

/** The acceleration, filtered (first order), from the physics' acceleration of each step. */
export function filterAcceleration(
  previous: number,
  acceleration: number,
  dt: number,
  filterSeconds: number,
): number {
  return previous + (acceleration - previous) * Math.min(1, dt / Math.max(filterSeconds, 1e-3));
}

/** 0 on the flat, 1 on a descent of `fullBelowGradient` and steeper, linear in between. */
export function descentWeight(params: CompensationParams, roadGradient: number): number {
  const span = params.activeBelowGradient - params.fullBelowGradient;
  return Math.min(1, Math.max(0, (params.activeBelowGradient - roadGradient) / span));
}

/**
 * What the missing inertia adds to the gradient, in rise over run, never negative (mode 2: the
 * trainer applies the gear, a gradient is a force at the virtual wheel). The crank inertia of the
 * virtual bike is M (R r)², of the flywheel m_I (1.218 · 34/14 · R)²; the missing part, times the
 * crank acceleration, as a force at the virtual wheel, is (1 - I_fly / I_road) M a and a gradient
 * of that force over M g is `(1 - I_fly / I_road) a / g`.
 */
export function compensationGradient(
  params: CompensationParams,
  input: {
    readonly ratio: number;
    readonly mass: number;
    readonly acceleration: number;
    readonly roadGradient: number;
  },
): number {
  const weight = descentWeight(params, input.roadGradient);
  if (params.gain <= 0 || input.acceleration <= 0 || input.ratio <= 0 || weight <= 0) {
    return 0;
  }
  const crankRoad = input.ratio * WHEEL_RADIUS;
  const inertiaFlywheel = params.flywheelMass * (FLYWHEEL_PER_CRANK * WHEEL_RADIUS) ** 2;
  const inertiaRoad = input.mass * crankRoad ** 2;
  const missing = Math.max(0, inertiaRoad - inertiaFlywheel);
  if (missing === 0) {
    return 0;
  }
  const acceleration = Math.min(params.maximumAcceleration, input.acceleration);
  const raw = (missing / inertiaRoad) * (acceleration / GRAVITY);
  return Math.min(params.maximum, Math.max(0, params.gain * weight * raw));
}
