// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineCapability } from './capabilities.ts';
import { defineEvent } from './events.ts';
import { defineService } from './services.ts';

/**
 * The rider's virtual drivetrain, independent of any trainer protocol. The capability is also a
 * temporal series (`hold`, never stale, ADR 0055): its value is the ratio of the virtual gear
 * (chainring teeth over cog teeth) from the moment the rider shifted.
 */
export interface VirtualGearCapability {
  /** The ratio of the real gear the rider pedals on the trainer, e.g. 34/14. */
  readonly realRatio: number;
  /** The ratio of every virtual gear, gear 1 first, ascending. */
  readonly ratios: readonly number[];
}

export const drivetrainVirtualGearCapability = defineCapability<
  VirtualGearCapability,
  'single',
  'drivetrain.virtual-gear'
>('drivetrain.virtual-gear', { cardinality: 'single' });

/** The virtual gear changed, in the turn of the shift: for what the rider sees, not for physics. */
export const drivetrainGearChangedEvent = defineEvent(
  'drivetrain.gear-changed',
  z.object({
    /** 1 … count. */
    index: z.number().int().positive(),
    ratio: z.number().positive(),
    count: z.number().int().positive(),
    /** Teeth of the chainring and the sprocket, with a bicycle's drivetrain (ADR 0060). */
    chainring: z.number().int().positive().optional(),
    sprocket: z.number().int().positive().optional(),
    /** Gear positions, with a bicycle's drivetrain: chainring 1 the smallest, sprocket 1 the largest. */
    front: z.number().int().positive().optional(),
    rear: z.number().int().positive().optional(),
  }),
);

export type DrivetrainGearChangedPayload = z.infer<typeof drivetrainGearChangedEvent.schema>;

/**
 * The rider asks for a shift in the activity screen: `up` one gear harder, `down` one gear easier.
 * The virtual gears shift as for a shift button of a controller.
 */
export const drivetrainShiftRequestedEvent = defineEvent(
  'drivetrain.shift-requested',
  z.object({
    change: z.enum(['up', 'down']),
    /** The derailleur, with a bicycle's drivetrain (ADR 0060); the rear without one. */
    derailleur: z.enum(['front', 'rear']).optional(),
  }),
);

export type DrivetrainShiftRequestedPayload = z.infer<typeof drivetrainShiftRequestedEvent.schema>;

/**
 * The rider asks for a change of the ERG target in the activity screen: `enter` starts ERG at the
 * default target, `up` and `down` change it by a step, `leave` ends ERG. The ERG driver turns it
 * into `trainer.target-power`. While a workout step holds the target, `leave` releases the
 * workout's hold (the trainer rides on the gradient and the gears) until `enter` takes it back:
 * the workout player follows both.
 */
export const trainerErgRequestedEvent = defineEvent(
  'trainer.erg-requested',
  z.object({ change: z.enum(['enter', 'up', 'down', 'leave']) }),
);

export type TrainerErgRequestedPayload = z.infer<typeof trainerErgRequestedEvent.schema>;

/**
 * The target power for ERG: watts, `null` to leave it. The ERG driver publishes it as an input
 * (the rider's own target); the workout player derives it from the ride's workout and its clock,
 * so a replay or a continued ride computes it again (ADR 0088).
 */
export const trainerTargetPowerEvent = defineEvent(
  'trainer.target-power',
  z.object({ watts: z.number().int().nonnegative().nullable() }),
);

export type TrainerTargetPowerPayload = z.infer<typeof trainerTargetPowerEvent.schema>;

export const trainerCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('request-control') }),
  z.object({ kind: z.literal('start') }),
  z.object({ kind: z.literal('target-power'), watts: z.number().int() }),
  /**
   * "RideOn" to the Zwift trainer service's control point (ADR 0134): `versioned` adds the two
   * bytes `02 00` that the Zwift app writes (SHIFTR, `DirConManager.cpp`).
   */
  z.object({ kind: z.literal('zwift-ride-on'), versioned: z.boolean() }),
  /**
   * The road simulation of the Zwift protocol, without the gear (HubCommand field 4, ADR 0134):
   * gradient as rise over run (0.0001 steps), Crr (0.00001 steps), CWa in kg/m (0.0001 steps),
   * wind in m/s (0.01 steps).
   */
  z.object({
    kind: z.literal('zwift-simulation'),
    gradient: z.number(),
    crr: z.number().nonnegative(),
    cw: z.number().nonnegative(),
    windSpeed: z.number(),
  }),
  /**
   * The physical parameters of the Zwift protocol (HubCommand field 5): the gear ratio the
   * trainer applies itself (0.0001 steps; 0 means no virtual gear) and the masses in kg (0.01).
   */
  z.object({
    kind: z.literal('zwift-physical'),
    gearRatio: z.number().nonnegative(),
    riderMass: z.number().nonnegative(),
    bikeMass: z.number().nonnegative(),
  }),
  z.object({
    kind: z.literal('simulation'),
    /** Rise over run, as encoded (0.0001 steps). */
    gradient: z.number(),
    crr: z.number().nonnegative(),
    /** kg/m */
    cw: z.number().nonnegative(),
    /** m/s */
    windSpeed: z.number(),
  }),
]);

export type TrainerCommand = z.infer<typeof trainerCommandSchema>;

/** A command a trainer device plugin sends, published right before its bytes are written. */
export const trainerCommandEvent = defineEvent(
  'trainer.command',
  z.object({ deviceId: z.string().min(1), command: trainerCommandSchema }),
);

export type TrainerCommandPayload = z.infer<typeof trainerCommandEvent.schema>;

/** `zwift-simulation`: the road without the gear, and the gear ratio, sent to the trainer's own shifting. */
export const trainerModeSchema = z.enum(['none', 'simulation', 'zwift-simulation', 'erg']);

export type TrainerMode = z.infer<typeof trainerModeSchema>;

export const trainerControlSchema = z.enum([
  'unsupported',
  'requested',
  'granted',
  'refused',
  'lost',
]);

export type TrainerControl = z.infer<typeof trainerControlSchema>;

/** Who shifts the virtual gears: ridrs (`app`, FTMS) or the trainer itself (`trainer`, Zwift protocol; ADR 0134). */
export const trainerShiftingModeSchema = z.enum(['app', 'trainer']);

export type TrainerShiftingMode = z.infer<typeof trainerShiftingModeSchema>;

export const DEFAULT_TRAINER_SHIFTING: TrainerShiftingMode = 'app';

/**
 * The rider's choice of who shifts, as an input of the ride (rule 13): the settings plugin
 * accepts it at start and whenever it changes, also during a ride. The trainer's device plugin
 * follows it without a reconnect.
 */
export const trainerShiftingChosenEvent = defineEvent(
  'trainer.shifting-chosen',
  z.object({ mode: trainerShiftingModeSchema }),
);

export type TrainerShiftingChosenPayload = z.infer<typeof trainerShiftingChosenEvent.schema>;

/** The one key of `trainer.shifting`. */
export const TRAINER_SHIFTING_KEY = 'app';

/** Changes who shifts at once; answered once the choice is kept, or could not be. */
export const trainerShiftingSetService = defineService('trainer.set-shifting', {
  request: z.object({ mode: trainerShiftingModeSchema }).strict(),
  response: z.object({}).strict(),
});

/**
 * Whether the virtual freewheel is on (ADR 0135), as an input of the ride like the choice of who
 * shifts: the settings plugin accepts it at start, whenever it changes and with every ride.
 */
export const trainerFreewheelChosenEvent = defineEvent(
  'trainer.freewheel-chosen',
  z.object({ enabled: z.boolean() }),
);

export type TrainerFreewheelChosenPayload = z.infer<typeof trainerFreewheelChosenEvent.schema>;

/** The one key of `trainer.freewheel`. */
export const TRAINER_FREEWHEEL_KEY = 'app';

/** The rider's choice, app state owned and kept by the settings plugin; off by default. */
export const trainerFreewheelState = defineState('trainer.freewheel', z.boolean());

/** Switches the virtual freewheel at once; answered once the choice is kept, or could not be. */
export const trainerFreewheelSetService = defineService('trainer.set-freewheel', {
  request: z.object({ enabled: z.boolean() }).strict(),
  response: z.object({}).strict(),
});

/**
 * Whether the inertia compensation is on (ADR 0136), as an input of the ride like the choice of
 * who shifts and the virtual freewheel: handed over at start, on a change and with every ride.
 */
export const trainerCompensationChosenEvent = defineEvent(
  'trainer.compensation-chosen',
  z.object({ enabled: z.boolean() }),
);

export type TrainerCompensationChosenPayload = z.infer<
  typeof trainerCompensationChosenEvent.schema
>;

/** The one key of `trainer.compensation`. */
export const TRAINER_COMPENSATION_KEY = 'app';

/** The rider's choice, app state owned and kept by the settings plugin; off by default. */
export const trainerCompensationState = defineState('trainer.compensation', z.boolean());

/** Switches the inertia compensation at once; answered once the choice is kept, or could not be. */
export const trainerCompensationSetService = defineService('trainer.set-compensation', {
  request: z.object({ enabled: z.boolean() }).strict(),
  response: z.object({}).strict(),
});

/**
 * Whether the catch-up assist is on (ADR 0137), as an input of the ride like the other trainer
 * choices: handed over at start, on a change and with every ride.
 */
export const trainerCatchUpChosenEvent = defineEvent(
  'trainer.catch-up-chosen',
  z.object({ enabled: z.boolean() }),
);

export type TrainerCatchUpChosenPayload = z.infer<typeof trainerCatchUpChosenEvent.schema>;

/** The one key of `trainer.catch-up`. */
export const TRAINER_CATCH_UP_KEY = 'app';

/** The rider's choice, app state owned and kept by the settings plugin; off by default. */
export const trainerCatchUpState = defineState('trainer.catch-up', z.boolean());

/** Switches the catch-up assist at once; answered once the choice is kept, or could not be. */
export const trainerCatchUpSetService = defineService('trainer.set-catch-up', {
  request: z.object({ enabled: z.boolean() }).strict(),
  response: z.object({}).strict(),
});

/**
 * The virtual freewheel option as a temporal series (`hold`, never stale), written by the
 * freewheel control and read by the virtual speed (ADR 0135): 0 inactive (off, or ERG), 1 on while
 * ridrs shifts, 2 on while the trainer shifts itself. Without a writer the option is off.
 */
export interface FreewheelOptionCapability {
  readonly defaultEnabled: boolean;
}

export const drivetrainFreewheelCapability = defineCapability<
  FreewheelOptionCapability,
  'single',
  'drivetrain.freewheel'
>('drivetrain.freewheel', { cardinality: 'single' });

/**
 * The state of the Zwift protocol on the connected trainer: `not-offered` (no Zwift service:
 * ridrs shifts itself), `idle` (offered, not asked for), `handshaking` ("RideOn" sent),
 * `ready` (the trainer answered), `no-answer` (it did not answer in time: ridrs shifts itself),
 * `gears-out-of-range` (it answered, but the ride's drivetrain has gears beyond Zwift's ratios:
 * ridrs shifts itself).
 */
export const trainerZwiftStateSchema = z.enum([
  'not-offered',
  'idle',
  'handshaking',
  'ready',
  'no-answer',
  'gears-out-of-range',
]);

export type TrainerZwiftState = z.infer<typeof trainerZwiftStateSchema>;

export const trainerShiftingStatusSchema = z.object({
  chosen: trainerShiftingModeSchema,
  /** Who really shifts now: `trainer` only while the Zwift protocol is ready. */
  active: trainerShiftingModeSchema,
  zwift: trainerZwiftStateSchema,
});

export type TrainerShiftingStatus = z.infer<typeof trainerShiftingStatusSchema>;

/**
 * App state under `TRAINER_SHIFTING_KEY`, owned and kept by the settings plugin: the rider's choice
 * and, from the trainer's `trainer.control-changed`, how far the trainer's own shifting is. Without
 * a trainer (`connected: false`) the choice stands and the rest is unknown.
 */
export const trainerShiftingState = defineState(
  'trainer.shifting',
  trainerShiftingStatusSchema.extend({ connected: z.boolean() }),
);

export type TrainerShiftingState = z.infer<typeof trainerShiftingState.schema>;

/** Whether ridrs controls the trainer, in which mode, and what the trainer can do. */
export const trainerControlChangedEvent = defineEvent(
  'trainer.control-changed',
  z.object({
    deviceId: z.string().min(1),
    mode: trainerModeSchema,
    control: trainerControlSchema,
    features: z.object({ simulation: z.boolean(), targetPower: z.boolean() }),
    /** The ERG target in force, in mode `erg`. */
    targetPower: z.number().int().optional(),
    /** Who shifts and how far the trainer's own shifting is; absent from older recordings. */
    shifting: trainerShiftingStatusSchema.optional(),
    /**
     * The inertia compensation while it is on (ADR 0136); absent while it is off: whether it works
     * (only with the trainer shifting itself), whether its criterion is active (a descent, the
     * bike accelerating: it adds a load), the filtered acceleration (m/s², to 0.1) and the
     * gradient it adds (rise over run, to 0.001).
     */
    compensation: z
      .object({
        applies: z.boolean(),
        active: z.boolean(),
        acceleration: z.number(),
        added: z.number(),
      })
      .optional(),
  }),
);

export type TrainerControlChangedPayload = z.infer<typeof trainerControlChangedEvent.schema>;

/**
 * What a trainer's Zwift service reported, for diagnosis on first use (ADR 0134): the answer to
 * "RideOn", the riding data (power, cadence, speed, heart rate) and every other packet by its
 * op code and bytes. Derived from the raw notifications; the device plugin publishes it.
 */
export const trainerZwiftDataEvent = defineEvent(
  'trainer.zwift-data',
  z.object({
    deviceId: z.string().min(1),
    kind: z.enum(['ride-on', 'riding-data', 'unknown', 'malformed']),
    power: z.number().optional(),
    cadence: z.number().optional(),
    /** Field 3 of the riding data as sent; its unit is not known (ADR 0134). */
    speedRaw: z.number().optional(),
    /** The wheel speed in m/s ridrs took from it; absent while it did not trust it. */
    speed: z.number().optional(),
    /** The unit the raw field was read as, when it was trusted. */
    speedUnit: z.enum(['km/h', 'm/s']).optional(),
    /** Why the speed was taken or not, in a few words. */
    speedNote: z.string().optional(),
    heartRate: z.number().optional(),
    opCode: z.number().int().optional(),
    /** The packet as hex, of the kinds `unknown` and `malformed`. */
    data: z.string().optional(),
    reason: z.string().optional(),
  }),
);

export type TrainerZwiftDataPayload = z.infer<typeof trainerZwiftDataEvent.schema>;
