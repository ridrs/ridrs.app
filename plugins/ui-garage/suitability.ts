// SPDX-License-Identifier: AGPL-3.0-or-later

import { type BicycleDocument, resolveBicycle } from './bicycle.ts';

/**
 * Gear suitability (ADR 0138): what the drivetrain editor's draft is good for, in four measured
 * values on four scales. Gear range and gear steps describe the drivetrain alone; climbing
 * capability also needs the rider; top speed potential describes the gearing, not a speed the
 * rider reaches. Nothing here is a score: every value has a unit, and every scale says only where
 * the value lies between two ends.
 */

/**
 * The physics the ride uses by default, mirrored here because a UI plugin reads no physics
 * capability: the rolling circumference of the freewheel model (`physics-virtual-speed`), the
 * rolling resistance (`physics-bicycle`), the drag area on the hoods (`physics-rider`), the air
 * density (`physics-environment`) and the lossless powertrain (`physics-powertrain`).
 */
export const SUITABILITY_PHYSICS = Object.freeze({
  /** m */
  wheelCircumference: 2.105,
  rollingResistance: 0.004,
  /** m² */
  cdA: 0.32,
  /** kg/m³ */
  airDensity: 1.225,
  /** m/s² */
  gravity: 9.81,
});

/** rpm: the cadence top speed potential is given at. */
export const TOP_SPEED_CADENCE = 90;

/**
 * rpm: the lowest cadence the climbing capability keeps in the easiest gear, a seated cadence a
 * rider holds on a long climb at threshold. An assumption, shown with the value.
 */
export const CLIMBING_CADENCE = 70;

/** A step counts as unusually large when it is this many times the drivetrain's median step. */
export const LARGE_STEP_FACTOR = 1.5;

/** The two ends of a scale, in the value's unit; `low` sits at the left end. */
export interface Scale {
  readonly low: number;
  readonly high: number;
}

/** Steepest gradient held at FTP in the easiest gear: moderate climbs to steep climbs. */
export const CLIMBING_SCALE: Scale = { low: 0.04, high: 0.2 };
/** km/h at 90 rpm in the hardest gear: low top gear to high top gear. */
export const TOP_SPEED_SCALE: Scale = { low: 40, high: 70 };
/** % of the easiest gear the hardest gear is: narrow range to wide range. */
export const RANGE_SCALE: Scale = { low: 200, high: 550 };
/** Median step (fraction): large jumps (left) to fine steps (right). */
export const STEPS_SCALE: Scale = { low: 0.2, high: 0.06 };

/** Where a value lies on a scale, 0 at its left end and 1 at its right one, clamped. */
export function scalePosition(value: number, scale: Scale): number {
  const at = (value - scale.low) / (scale.high - scale.low);
  return Math.min(1, Math.max(0, at));
}

/** A third of a scale: what the assessment's text says. */
export type Band = 'low' | 'middle' | 'high';

export function bandOf(position: number): Band {
  return position < 1 / 3 ? 'low' : position < 2 / 3 ? 'middle' : 'high';
}

export interface PathGear {
  readonly front: number;
  readonly rear: number;
  readonly chainring: number;
  readonly sprocket: number;
  readonly ratio: number;
}

/**
 * Two gears closer than this (5 %) are one gear twice: a 2 × drivetrain's overlapping gears, which
 * add no step of their own.
 */
export const DOUBLED_GEAR = 0.05;

/**
 * The drivetrain's distinct gears, easiest first, whatever the shifting mode: every chainring with
 * every sprocket, a gear dropped where it is less than {@link DOUBLED_GEAR} harder than the last
 * gear kept. The gears belong to the chainrings and the cassette; the mode only changes the order
 * in which a rider reaches them.
 */
export function distinctGears(document: BicycleDocument): readonly PathGear[] {
  const { chainrings, sprockets } = resolveBicycle(document).drivetrain;
  const all = chainrings
    .flatMap((chainring, f) =>
      sprockets.map((sprocket, r) => ({
        front: f + 1,
        rear: r + 1,
        chainring,
        sprocket,
        ratio: chainring / sprocket,
      })),
    )
    .sort((a, b) => a.ratio - b.ratio);
  const kept: PathGear[] = [];
  for (const gear of all) {
    const last = kept.at(-1);
    if (!last || gear.ratio / last.ratio - 1 >= DOUBLED_GEAR) kept.push(gear);
  }
  return kept;
}

export interface GearStep {
  readonly from: PathGear;
  readonly to: PathGear;
  /** The cadence change of the shift, a fraction: 0.12 is 12 %. */
  readonly step: number;
  /** At least {@link LARGE_STEP_FACTOR} times the median step. */
  readonly large: boolean;
}

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

/** The steps between the distinct gears, easiest first: how much the cadence changes. */
export function gearSteps(document: BicycleDocument): readonly GearStep[] {
  const gears = distinctGears(document);
  const raw = gears.slice(1).map((to, i) => {
    const from = gears[i] as PathGear;
    return { from, to, step: to.ratio / from.ratio - 1 };
  });
  const typical = median(raw.map((s) => s.step));
  return raw.map((s) => ({ ...s, large: raw.length > 2 && s.step >= LARGE_STEP_FACTOR * typical }));
}

/** The athlete as far as the climbing capability needs it. */
export interface SuitabilityAthlete {
  /** W */
  readonly ftp?: number | undefined;
  /** kg */
  readonly weight?: number | undefined;
}

/** m/s at this cadence in a gear of this ratio. */
export function speedAt(cadence: number, ratio: number): number {
  return (cadence / 60) * ratio * SUITABILITY_PHYSICS.wheelCircumference;
}

/**
 * The steepest gradient (rise over run) on which this power holds this speed: power = speed ×
 * (weight force × (sin θ + Crr cos θ)) + ½ ρ CdA speed³, in still air. 0 when the power does not
 * even hold the speed on the flat.
 */
export function steepestGradient(power: number, mass: number, speed: number): number {
  const { rollingResistance: crr, cdA, airDensity, gravity } = SUITABILITY_PHYSICS;
  const climbing = (power - 0.5 * airDensity * cdA * speed ** 3) / (speed * mass * gravity);
  const norm = Math.sqrt(1 + crr * crr);
  if (climbing <= crr) {
    return 0;
  }
  const angle = Math.asin(Math.min(1, climbing / norm)) - Math.atan(crr);
  return Math.tan(angle);
}

export interface GearSuitability {
  readonly climbing: {
    /** m/s at {@link CLIMBING_CADENCE} in the easiest gear. */
    readonly speed: number;
    /** What the rider's profile lacks for the rest. */
    readonly missing: readonly ('ftp' | 'weight')[];
    /** Rise over run; absent while the profile lacks the FTP or the weight. */
    readonly gradient?: number;
    readonly wattsPerKilogram?: number;
  };
  readonly topSpeed: {
    /** m/s at {@link TOP_SPEED_CADENCE} in the hardest gear. */
    readonly speed: number;
  };
  readonly range: {
    /** The hardest gear in % of the easiest. */
    readonly percent: number;
  };
  readonly steps: {
    /** The value and its place on the scale: the median step. */
    readonly median: number;
    readonly largest: number;
    readonly count: number;
  };
}

/**
 * The four values of the draft (ADR 0138), none of them changed by the shifting mode. Climbing capability: the steepest gradient on which the
 * rider at FTP keeps {@link CLIMBING_CADENCE} rpm in the easiest gear, rider and bicycle together.
 */
export function gearSuitability(
  document: BicycleDocument,
  athlete: SuitabilityAthlete,
): GearSuitability {
  const ratios = distinctGears(document).map((g) => g.ratio);
  const easiest = Math.min(...ratios);
  const hardest = Math.max(...ratios);
  const climbingSpeed = speedAt(CLIMBING_CADENCE, easiest);
  const missing = [
    ...(athlete.ftp === undefined ? (['ftp'] as const) : []),
    ...(athlete.weight === undefined ? (['weight'] as const) : []),
  ];
  const climbing =
    athlete.ftp !== undefined && athlete.weight !== undefined
      ? {
          speed: climbingSpeed,
          missing,
          gradient: steepestGradient(athlete.ftp, athlete.weight + document.mass, climbingSpeed),
          wattsPerKilogram: athlete.ftp / athlete.weight,
        }
      : { speed: climbingSpeed, missing };
  const steps = gearSteps(document).map((s) => s.step);
  const largest = steps.length ? Math.max(...steps) : 0;
  return {
    climbing,
    topSpeed: { speed: speedAt(TOP_SPEED_CADENCE, hardest) },
    range: { percent: (hardest / easiest) * 100 },
    steps: {
      median: median(steps),
      largest,
      count: steps.length,
    },
  };
}
