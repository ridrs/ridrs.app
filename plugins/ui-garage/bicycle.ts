// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type Bicycle,
  bicycleSchema,
  type SettingsDocument,
  shiftModeSchema,
} from '@ridrs/contracts';
import { z } from 'zod';
import di2 from './equipment/shimano-di2-2x12.json' with { type: 'json' };

const gear = z.number().int().positive();
const shiftPoint = z.object({ fromRearGear: gear, toRearGear: gear });
const teeth = z.array(z.number().int().positive());

/** The options a groupset is sold with, one of them its default (brief 19, G1). */
const optionsOf = (count: { readonly min: number; readonly max: number }) =>
  z
    .object({
      default: z.string().min(1),
      options: z
        .array(z.object({ id: z.string().min(1), teeth: teeth.min(count.min).max(count.max) }))
        .min(1),
    })
    .refine((o) => o.options.some((option) => option.id === o.default), {
      message: 'The default must be one of the options',
    });

/**
 * An equipment specification file: a groupset family, the chainrings and cassettes it is sold
 * with, and how it shifts. Only the values the ride uses are read; the descriptions, evidence and
 * sources stay in the file.
 */
export const specificationSchema = z.object({
  id: z.string().min(1),
  make: z.string().min(1),
  name: z.string().min(1),
  chainringOptions: optionsOf({ min: 1, max: 2 }),
  cassetteOptions: optionsOf({ min: 1, max: 13 }),
  shifting: z.object({
    system: z.literal('shimano-di2'),
    semiSynchro: z.object({ rearCompensation: z.object({ sprockets: z.number().int().min(0).max(4) }) }),
    fullSynchro: z.object({
      shiftPoints: z.object({ toLargeChainring: shiftPoint, toSmallChainring: shiftPoint }),
    }),
  }),
});

export type Specification = z.infer<typeof specificationSchema>;

/** The groupsets the garage offers, from the specification files next to this module. */
export const SPECIFICATIONS: readonly Specification[] = [specificationSchema.parse(di2)];

const DEFAULT_SPECIFICATION = SPECIFICATIONS[0] as Specification;

/** What the rider sets in the garage; everything else comes from the specification (ADR 0060). */
export const bicycleDocumentSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    /** kg */
    mass: z.number().min(5).max(25),
    /** The id of a specification file: the groupset. */
    groupset: z.string().min(1),
    /** The id of one of its chainring options. */
    chainrings: z.string().min(1),
    /** The id of one of its cassette options. */
    cassette: z.string().min(1),
    shiftMode: shiftModeSchema,
    /** Chainring 1 is the smallest, sprocket 1 the largest. */
    startGear: z.object({ front: gear, rear: gear }).strict(),
  })
  .strict();

export type BicycleDocument = z.infer<typeof bicycleDocumentSchema>;

/**
 * Version 1 named one specification per drivetrain (ADR 0060); version 2 names the groupset and
 * its chainring and cassette options (brief 19).
 */
const VERSION_1_DRIVETRAINS: Readonly<
  Record<string, Pick<BicycleDocument, 'groupset' | 'chainrings' | 'cassette'>>
> = {
  'shimano-di2-2x12-50-34-11-34': { groupset: 'shimano-di2-2x12', chainrings: '50-34', cassette: '11-34' },
};

function migrate(fromVersion: number, value: unknown): unknown {
  if (fromVersion !== 1 || typeof value !== 'object' || value === null) {
    return value;
  }
  const { drivetrain, ...rest } = value as { readonly drivetrain?: unknown };
  const named = typeof drivetrain === 'string' ? VERSION_1_DRIVETRAINS[drivetrain] : undefined;
  if (!named) {
    throw new Error(`The drivetrain ${String(drivetrain)} of version 1 is not known`);
  }
  return { ...rest, ...named };
}

export const BICYCLE_DOCUMENT: SettingsDocument<BicycleDocument> = {
  name: 'bicycle',
  version: 2,
  schema: bicycleDocumentSchema,
  migrate,
};

/** A road bicycle of 10 kg (the old default of `physics-bicycle`), in 34 × 17. */
export const DEFAULT_BICYCLE: BicycleDocument = {
  name: 'My bike',
  mass: 10,
  groupset: DEFAULT_SPECIFICATION.id,
  chainrings: DEFAULT_SPECIFICATION.chainringOptions.default,
  cassette: DEFAULT_SPECIFICATION.cassetteOptions.default,
  shiftMode: 'manual',
  startGear: { front: 1, rear: 7 },
};

export function specificationOf(id: string): Specification {
  return SPECIFICATIONS.find((spec) => spec.id === id) ?? DEFAULT_SPECIFICATION;
}

type Options = Specification['chainringOptions'];

/** The teeth of the option with this id; the default option's if the groupset has no such one. */
function teethOf(options: Options, id: string): readonly number[] {
  const chosen = options.options.find((option) => option.id === id);
  return (chosen ?? options.options.find((option) => option.id === options.default))?.teeth ?? [];
}

/** The groupset and the teeth of the chainrings and the cassette the document chose. */
export function drivetrainOf(document: BicycleDocument): {
  readonly spec: Specification;
  readonly chainrings: readonly number[];
  readonly sprockets: readonly number[];
} {
  const spec = specificationOf(document.groupset);
  return {
    spec,
    chainrings: teethOf(spec.chainringOptions, document.chainrings),
    sprockets: teethOf(spec.cassetteOptions, document.cassette),
  };
}

/**
 * The bicycle as a ride uses it: the document with its drivetrain's teeth and shift map. A start
 * gear outside the drivetrain is moved to its nearest end.
 */
export function resolveBicycle(document: BicycleDocument): Bicycle {
  const { spec, chainrings, sprockets } = drivetrainOf(document);
  const { toLargeChainring, toSmallChainring } = spec.shifting.fullSynchro.shiftPoints;
  return bicycleSchema.parse({
    name: document.name,
    mass: document.mass,
    drivetrain: {
      id: spec.id,
      chainrings,
      sprockets,
      shifting: {
        system: spec.shifting.system,
        mode: document.shiftMode,
        semiSynchroCompensation: spec.shifting.semiSynchro.rearCompensation.sprockets,
        fullSynchro: {
          toLarge: { fromRear: toLargeChainring.fromRearGear, toRear: toLargeChainring.toRearGear },
          toSmall: { fromRear: toSmallChainring.fromRearGear, toRear: toSmallChainring.toRearGear },
        },
      },
      startGear: {
        front: Math.min(document.startGear.front, chainrings.length),
        rear: Math.min(document.startGear.rear, sprockets.length),
      },
    },
  });
}

/** The gear of the document's drivetrain with these teeth, for the scenarios' steps. */
export function gearWithTeeth(
  document: BicycleDocument,
  chainring: number,
  sprocket: number,
): { readonly front: number; readonly rear: number } | undefined {
  const { chainrings, sprockets } = drivetrainOf(document);
  const front = chainrings.indexOf(chainring) + 1;
  const rear = sprockets.indexOf(sprocket) + 1;
  return front > 0 && rear > 0 ? { front, rear } : undefined;
}
