// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The catch-up assist (ADR 0137), for the trainer shifting itself (mode 2) only: a trainer in the
 * Zwift mode has a freehub of its own and loads the legs again only once the pedals have caught up
 * with its simulated bike. After an upshift at speed the bike, not the legs, closes that gap, which
 * takes seconds. While the pedals are behind, the assist adds incline in proportion to the gap, so
 * that the bike slows sooner; it fades out as they close in.
 */

export interface CatchUpParams {
  /** Rise over run added per unit of gap (1 − pedal speed / bike speed). */
  readonly gain: number;
  /** The most the assist adds to the gradient. */
  readonly maximum: number;
  /** The pedals count as caught up within this fraction of the bike's speed. */
  readonly engagedWithin: number;
  /** s after the upshift the assist ends at the latest. */
  readonly maximumSeconds: number;
  /** rpm below which the rider is not pedalling (a coast is never braked). */
  readonly minimumCadence: number;
  /** W below which the rider is not pedalling. */
  readonly minimumPower: number;
  /** Rolling circumference of the wheel the pedal speed is estimated with, m. */
  readonly wheelCircumference: number;
}

/** A first guess, to be checked on the trainer (ADR 0137). */
export const CATCH_UP_DEFAULTS: CatchUpParams = Object.freeze({
  gain: 0.5,
  maximum: 0.04,
  engagedWithin: 0.03,
  maximumSeconds: 6,
  minimumCadence: 40,
  minimumPower: 30,
  wheelCircumference: 2.105,
});

/** What the rider and the bike do at a moment. */
export interface CatchUpInput {
  /** rpm, from the trainer. */
  readonly cadence: number;
  /** W, from the trainer. */
  readonly power: number;
  /** The virtual gear ratio the trainer applies. */
  readonly ratio: number;
  /** m/s, the virtual bike's. */
  readonly speed: number;
}

/** Whether the rider pedals: a coast or a stopped crank is never braked. */
export function pedalling(params: CatchUpParams, input: CatchUpInput): boolean {
  return input.cadence >= params.minimumCadence && input.power >= params.minimumPower;
}

/** 1 − pedal speed / bike speed: how far the pedals are behind the bike, 0 when they are not. */
export function catchUpGap(params: CatchUpParams, input: CatchUpInput): number {
  if (input.speed <= 0 || input.ratio <= 0) {
    return 0;
  }
  const pedalSpeed = (input.cadence / 60) * input.ratio * params.wheelCircumference;
  return Math.max(0, 1 - pedalSpeed / input.speed);
}

/** The gradient the assist adds for a gap: in proportion, at most `maximum`, 0 once caught up. */
export function catchUpGradient(params: CatchUpParams, gap: number): number {
  if (gap <= params.engagedWithin) {
    return 0;
  }
  return Math.min(params.maximum, params.gain * gap);
}
