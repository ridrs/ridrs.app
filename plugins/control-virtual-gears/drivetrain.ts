// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Drivetrain, shiftingSystemOf } from '@ridrs/contracts';

/** Chainring 1 is the smallest, sprocket 1 the largest, as Shimano numbers them. */
export interface GearPosition {
  readonly front: number;
  readonly rear: number;
}

export type Side = 'left' | 'right';
export type Direction = 'harder' | 'easier';
export type Derailleur = 'front' | 'rear';

/** A shift of one derailleur; `toggle` moves the front to the other chainring. */
export interface Shift {
  readonly derailleur: Derailleur;
  readonly direction: Direction | 'toggle';
}

/**
 * How a groupset's controls are laid out (brief 19, G3):
 * - `derailleurs`: the left control moves the front, the right one the rear (Di2, Campagnolo).
 * - `rear`: one chainring; both controls move the rear.
 * - `paddles`: SRAM AXS; one paddle shifts the rear (right harder, left easier), both together
 *   switch the chainring.
 * - `none`: a single-speed.
 */
export type Controls = 'derailleurs' | 'rear' | 'paddles' | 'none';

export function controlsOf(drivetrain: Drivetrain): Controls {
  const system = shiftingSystemOf(drivetrain.shifting);
  if (system === 'none') {
    return 'none';
  }
  if (system === 'sram-axs') {
    return 'paddles';
  }
  return drivetrain.chainrings.length > 1 ? 'derailleurs' : 'rear';
}

/** The shift of a press of a control that has its own buttons for harder and easier. */
export function shiftOfPress(
  drivetrain: Drivetrain,
  side: Side,
  direction: Direction,
): Shift | undefined {
  switch (controlsOf(drivetrain)) {
    case 'derailleurs':
      return { derailleur: side === 'left' ? 'front' : 'rear', direction };
    case 'rear':
      return { derailleur: 'rear', direction };
    default:
      return undefined;
  }
}

/** The shift of SRAM AXS paddles let go: one paddle shifts the rear, both switch the chainring. */
export function shiftOfPaddles(
  drivetrain: Drivetrain,
  sides: ReadonlySet<Side>,
): Shift | undefined {
  if (sides.has('left') && sides.has('right')) {
    return drivetrain.chainrings.length > 1
      ? { derailleur: 'front', direction: 'toggle' }
      : undefined;
  }
  if (sides.has('right')) {
    return { derailleur: 'rear', direction: 'harder' };
  }
  return sides.has('left') ? { derailleur: 'rear', direction: 'easier' } : undefined;
}

const clamp = (value: number, max: number) => Math.min(max, Math.max(1, value));

export function teethAt(
  drivetrain: Drivetrain,
  at: GearPosition,
): { readonly chainring: number; readonly sprocket: number } {
  return {
    chainring: drivetrain.chainrings[at.front - 1] ?? 1,
    sprocket: drivetrain.sprockets[at.rear - 1] ?? 1,
  };
}

/** Chainring teeth over sprocket teeth. */
export function ratioAt(drivetrain: Drivetrain, at: GearPosition): number {
  const { chainring, sprocket } = teethAt(drivetrain, at);
  return chainring / sprocket;
}

/** Every combination's ratio once, easiest first: the gears as the trainer load counts them. */
export function drivetrainRatios(drivetrain: Drivetrain): readonly number[] {
  const ratios = new Set<number>();
  drivetrain.chainrings.forEach((_, f) => {
    drivetrain.sprockets.forEach((_, r) => {
      ratios.add(ratioAt(drivetrain, { front: f + 1, rear: r + 1 }));
    });
  });
  return [...ratios].sort((a, b) => a - b);
}

/** Sprockets the rear moves against a front shift: Di2 semi- and full synchro, AXS compensating. */
function compensationOf(drivetrain: Drivetrain): number {
  const shifting = drivetrain.shifting;
  if (!('mode' in shifting) || shifting.mode === 'manual') {
    return 0;
  }
  if ('semiSynchroCompensation' in shifting) {
    return shifting.semiSynchroCompensation ?? 0;
  }
  return 'compensation' in shifting && shifting.mode === 'compensating' ? shifting.compensation : 0;
}

function shiftFront(
  drivetrain: Drivetrain,
  at: GearPosition,
  direction: Shift['direction'],
): GearPosition {
  const harder = direction === 'toggle' ? at.front === 1 : direction === 'harder';
  const front = clamp(at.front + (harder ? 1 : -1), drivetrain.chainrings.length);
  if (front === at.front) {
    return at;
  }
  // A larger chainring is harder: the rear goes to larger sprockets (lower numbers) to soften it.
  const compensation = compensationOf(drivetrain);
  return {
    front,
    rear: clamp(at.rear + (harder ? -compensation : compensation), drivetrain.sprockets.length),
  };
}

/** AXS sequential: the next gear of the sequence with a higher (harder) or lower ratio. */
function nextInSequence(
  drivetrain: Drivetrain,
  sequence: readonly GearPosition[],
  at: GearPosition,
  direction: Direction,
): GearPosition {
  const ratio = ratioAt(drivetrain, at);
  let next: GearPosition | undefined;
  for (const candidate of sequence) {
    const r = ratioAt(drivetrain, candidate);
    if (direction === 'harder' ? r > ratio : r < ratio) {
      const best = next ? ratioAt(drivetrain, next) : undefined;
      if (best === undefined || (direction === 'harder' ? r < best : r > best)) {
        next = candidate;
      }
    }
  }
  return next ? { front: next.front, rear: next.rear } : at;
}

function shiftRear(drivetrain: Drivetrain, at: GearPosition, direction: Direction): GearPosition {
  const shifting = drivetrain.shifting;
  const fullSynchro = 'fullSynchro' in shifting ? shifting.fullSynchro : undefined;
  if (
    fullSynchro &&
    'mode' in shifting &&
    shifting.mode === 'full-synchro' &&
    drivetrain.chainrings.length === 2
  ) {
    if (direction === 'harder' && at.front === 1 && at.rear >= fullSynchro.toLarge.fromRear) {
      return { front: 2, rear: clamp(fullSynchro.toLarge.toRear, drivetrain.sprockets.length) };
    }
    if (direction === 'easier' && at.front === 2 && at.rear <= fullSynchro.toSmall.fromRear) {
      return { front: 1, rear: clamp(fullSynchro.toSmall.toRear, drivetrain.sprockets.length) };
    }
  }
  if ('sequence' in shifting && shifting.mode === 'sequential') {
    return nextInSequence(drivetrain, shifting.sequence, at, direction);
  }
  // A smaller sprocket is harder; sprockets are numbered from the largest.
  const rear = clamp(at.rear + (direction === 'harder' ? 1 : -1), drivetrain.sprockets.length);
  return rear === at.rear ? at : { front: at.front, rear };
}

/**
 * One shift of a drivetrain (ADR 0060, brief 19), whichever control asked for it. The front: a
 * shift to the other chainring, compensated by the rear in Di2 semi- and full synchro and in AXS
 * compensating mode. The rear: one sprocket; Di2 full synchro switches the chainring at its shift
 * points (harder on the small chainring from the shift point's sprocket or beyond, easier on the
 * large one at its shift point or below); AXS sequential goes to the next gear of its sequence by
 * ratio. A single-speed never shifts; nothing moves beyond the ends.
 */
export function shiftDrivetrain(
  drivetrain: Drivetrain,
  at: GearPosition,
  shift: Shift,
): GearPosition {
  if (shiftingSystemOf(drivetrain.shifting) === 'none') {
    return at;
  }
  if (shift.derailleur === 'front') {
    return shiftFront(drivetrain, at, shift.direction);
  }
  return shift.direction === 'toggle' ? at : shiftRear(drivetrain, at, shift.direction);
}
