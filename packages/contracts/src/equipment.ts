// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineEvent } from './events.ts';

/** How the Di2 shifts: each shifter its own derailleur, or the front helped by the rear (ADR 0060). */
export const shiftModeSchema = z.enum(['manual', 'semi-synchro', 'full-synchro']);

export type ShiftMode = z.infer<typeof shiftModeSchema>;

const teeth = z.number().int().min(9).max(60);
const gear = z.number().int().positive();

/** A switch of the chainring in full synchro: from a rear gear, to a rear gear (gear 1 = largest). */
const shiftPointSchema = z.object({ fromRear: gear, toRear: gear }).strict();

/** A Di2's shift map: its mode, the semi-synchro compensation and the full-synchro shift points. */
const di2ShiftMap = {
  mode: shiftModeSchema,
  /** Sprockets the rear shifts against a front shift in semi-synchro. */
  semiSynchroCompensation: z.number().int().min(0).max(4),
  /** Where full synchro switches the chainring: shifting harder on 1, easier on 2. */
  fullSynchro: z.object({ toLarge: shiftPointSchema, toSmall: shiftPointSchema }).strict(),
};

/** How SRAM AXS shifts: each paddle the rear, or with the front helped by the rear (brief 19). */
export const axsShiftModeSchema = z.enum(['manual', 'compensating', 'sequential']);

export type AxsShiftMode = z.infer<typeof axsShiftModeSchema>;

const position = z.object({ front: gear, rear: gear }).strict();

/**
 * How a drivetrain shifts, named by its shifting system (brief 19): the values the ride needs,
 * resolved from the groupset's specification.
 * - `shimano-di2`: the Di2 shift map (ADR 0060); a groupset without synchronized shifting (one
 *   chainring) has neither the compensation nor the shift points and shifts manually.
 * - `sram-axs`: `compensation`, the sprockets the rear moves against a front shift in
 *   compensating mode; `paddleWindow`, how long a paddle press waits for the other paddle before
 *   it shifts the rear; `sequence`, the gears sequential mode runs through, easiest first.
 * - `campagnolo-wireless`, `campagnolo-mechanical`: each control its derailleur.
 * - `none`: a single-speed.
 *
 * A bicycle handed over before drivetrains named their system carries the Di2 shift map without
 * `system` (ADR 0060); every recording made since then holds it. That shape is read as it is and
 * never rewritten, so those rides replay identically; `shiftingSystemOf` reads it as Di2.
 */
export const shiftingSchema = z.union([
  z
    .object({
      system: z.literal('shimano-di2'),
      mode: shiftModeSchema,
      semiSynchroCompensation: di2ShiftMap.semiSynchroCompensation.optional(),
      fullSynchro: di2ShiftMap.fullSynchro.optional(),
    })
    .strict(),
  z
    .object({
      system: z.literal('sram-axs'),
      mode: axsShiftModeSchema,
      compensation: z.number().int().min(0).max(4),
      /** ms after a paddle press in which the other paddle makes it a front shift (two chainrings). */
      paddleWindow: z.number().int().min(0).max(500),
      sequence: z.array(position),
    })
    .strict(),
  z.object({ system: z.literal('campagnolo-wireless'), mode: z.literal('manual') }).strict(),
  z.object({ system: z.literal('campagnolo-mechanical'), mode: z.literal('manual') }).strict(),
  z.object({ system: z.literal('none') }).strict(),
  z.object(di2ShiftMap).strict(),
]);

export type Shifting = z.infer<typeof shiftingSchema>;

export type ShiftingSystem =
  | 'shimano-di2'
  | 'sram-axs'
  | 'campagnolo-wireless'
  | 'campagnolo-mechanical'
  | 'none';

/** The shifting system of a drivetrain; a shift map without one is a Di2's (ADR 0060). */
export function shiftingSystemOf(shifting: Shifting): ShiftingSystem {
  return 'system' in shifting ? shifting.system : 'shimano-di2';
}

/** Gears one hold shifts at most in a direction; `null` until the button is let go. */
const holdMaximum = z.number().int().min(1).max(13).nullable();

/**
 * Holding a shift button (brief 19, stage 5): the rear shifts again `startDelay` ms after the
 * press and then every `interval` ms, at most `maximum` gears in all, until the button is let go.
 * The front never shifts more than once. Without it a press shifts once, however long it is held.
 */
export const multiShiftSchema = z
  .object({
    startDelay: z.number().int().min(50).max(3000),
    interval: z.number().int().min(50).max(2000),
    maximum: z.object({ harder: holdMaximum, easier: holdMaximum }).strict(),
  })
  .strict();

export type MultiShift = z.infer<typeof multiShiftSchema>;

/**
 * The drivetrain of a bicycle as a ride uses it, resolved from its specification: the teeth and
 * the shift map themselves, so a later change of the specification never changes a recorded ride.
 * Gears are numbered as Shimano numbers them: chainring 1 is the smallest, sprocket 1 the largest.
 */
export const drivetrainSchema = z
  .object({
    /** The groupset it was resolved from (a specification id before brief 19). */
    id: z.string().min(1),
    /** The groupset's name, for the rider to read (brief 19); bicycles handed over before have none. */
    name: z.string().min(1).max(80).optional(),
    chainrings: z.array(teeth).min(1).max(2),
    sprockets: z.array(teeth).min(1).max(13),
    shifting: shiftingSchema,
    multiShift: multiShiftSchema.optional(),
    startGear: z.object({ front: gear, rear: gear }).strict(),
  })
  .strict()
  .refine(
    (d) => d.startGear.front <= d.chainrings.length && d.startGear.rear <= d.sprockets.length,
    { message: 'The start gear must be one of the drivetrain', path: ['startGear'] },
  )
  .refine(
    (d) =>
      shiftingSystemOf(d.shifting) !== 'none' ||
      (d.chainrings.length === 1 && d.sprockets.length === 1),
    { message: 'A single-speed has one chainring and one sprocket', path: ['shifting'] },
  )
  .refine(
    (d) =>
      !('sequence' in d.shifting) ||
      d.shifting.sequence.every(
        (at) => at.front <= d.chainrings.length && at.rear <= d.sprockets.length,
      ),
    {
      message: 'The sequence must run through gears of the drivetrain',
      path: ['shifting', 'sequence'],
    },
  )
  .refine(
    (d) =>
      !('mode' in d.shifting) ||
      (d.shifting.mode !== 'semi-synchro' && d.shifting.mode !== 'full-synchro') ||
      ('semiSynchroCompensation' in d.shifting &&
        d.shifting.semiSynchroCompensation !== undefined &&
        (d.shifting.mode !== 'full-synchro' || d.shifting.fullSynchro !== undefined)),
    {
      message: 'Synchronized shifting needs its compensation and shift points',
      path: ['shifting'],
    },
  )
  .refine(
    (d) =>
      !('sequence' in d.shifting) ||
      d.shifting.mode !== 'sequential' ||
      d.shifting.sequence.length > 1,
    { message: 'Sequential shifting needs a sequence', path: ['shifting', 'sequence'] },
  );

export type Drivetrain = z.infer<typeof drivetrainSchema>;

/** The bicycle a ride is ridden with (ADR 0060). */
export const bicycleSchema = z
  .object({
    name: z.string().min(1).max(40),
    /** kg */
    mass: z.number().min(5).max(25),
    drivetrain: drivetrainSchema,
  })
  .strict();

export type Bicycle = z.infer<typeof bicycleSchema>;

/**
 * The bicycle the next ride will be ridden with: an input, from the garage at host start and after
 * every change. It never changes a ride under way.
 */
export const equipmentBicycleChangedEvent = defineEvent('equipment.bicycle-changed', bicycleSchema);

export type EquipmentBicycleChangedPayload = z.infer<typeof equipmentBicycleChangedEvent.schema>;

/**
 * The bicycle frozen for a ride: published by the activity session when a new session starts,
 * right before it runs, and kept for the whole session (pause, resume and continuing included).
 * Not published without a bicycle: then the physics keeps its defaults.
 */
export const activityEquipmentEvent = defineEvent(
  'activity.equipment',
  z.object({ sessionId: z.string().min(1), bicycle: bicycleSchema }).strict(),
);

export type ActivityEquipmentPayload = z.infer<typeof activityEquipmentEvent.schema>;
