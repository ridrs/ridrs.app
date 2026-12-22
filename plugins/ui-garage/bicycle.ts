// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Bicycle, bicycleSchema, type SettingsDocument } from '@ridrs/contracts';
import { z } from 'zod';
import campagnoloEkar from './equipment/campagnolo-ekar-1x13.json' with { type: 'json' };
import campagnoloSuperRecordWireless from './equipment/campagnolo-super-record-wireless-2x12.json' with {
  type: 'json',
};
import shimanoDi2 from './equipment/shimano-di2-2x12.json' with { type: 'json' };
import shimanoGrxDi2 from './equipment/shimano-grx-di2-1x12.json' with { type: 'json' };
import singleSpeed from './equipment/single-speed.json' with { type: 'json' };
import sramAxs from './equipment/sram-axs-2x12.json' with { type: 'json' };
import sramEagleAxs from './equipment/sram-eagle-axs-1x12.json' with { type: 'json' };
import sramXplrAxs from './equipment/sram-xplr-axs-1x13.json' with { type: 'json' };

const gear = z.number().int().positive();
const shiftPoint = z.object({ fromRearGear: gear, toRearGear: gear });
const toothCount = z.number().int().min(9).max(60);
const rearCompensation = z.object({ sprockets: z.number().int().min(0).max(4) });

/** The options a groupset is sold with, one of them its default (brief 19, G1). */
const optionsOf = (count: { readonly min: number; readonly max: number }) =>
  z
    .object({
      default: z.string().min(1),
      options: z
        .array(
          z.object({
            id: z.string().min(1),
            teeth: z.array(toothCount).min(count.min).max(count.max),
          }),
        )
        .min(1),
    })
    .refine((o) => o.options.some((option) => option.id === o.default), {
      message: 'The default must be one of the options',
    });

/** The teeth a single-speed may have (brief 19, G6). */
const toothRange = z
  .object({ min: toothCount, max: toothCount, default: toothCount })
  .refine((r) => r.min <= r.default && r.default <= r.max, {
    message: 'The default must be in the range',
  });

/** How the groupset shifts; only the values the ride uses are read. */
const shiftingSchema = z.discriminatedUnion('system', [
  z.object({
    system: z.literal('shimano-di2'),
    semiSynchro: z.object({ rearCompensation }).optional(),
    fullSynchro: z
      .object({
        shiftPoints: z.object({ toLargeChainring: shiftPoint, toSmallChainring: shiftPoint }),
      })
      .optional(),
  }),
  z.object({
    system: z.literal('sram-axs'),
    /** ms a paddle press waits for the other paddle (an assumption, see the files). */
    paddleWindow: z.number().int().min(0).max(500),
    compensating: z.object({ rearCompensation }).optional(),
    /** Sequential: the large chainring's easiest gear in the sequence; the small chainring runs below it. */
    sequential: z.object({ largeChainringFromRearGear: gear }).optional(),
  }),
  z.object({ system: z.literal('campagnolo-wireless') }),
  z.object({ system: z.literal('campagnolo-mechanical') }),
  z.object({ system: z.literal('none') }),
]);

const named = { id: z.string().min(1), make: z.string().min(1), name: z.string().min(1) };

const holdMaximum = z.number().int().min(1).max(13).nullable();

/** Holding a shift button (stage 5): the values the ride uses; the file says which are assumptions. */
const multiShiftSpec = z.object({
  startDelay: z.number().int().min(50).max(3000),
  interval: z.number().int().min(50).max(2000),
  maximum: z.object({ harder: holdMaximum, easier: holdMaximum }),
});

/**
 * An equipment specification file: a groupset family, the chainrings and cassettes it is sold
 * with (a single-speed: the range of its teeth), and how it shifts. The descriptions, evidence and
 * sources stay in the file.
 */
export const specificationSchema = z.union([
  z.object({
    ...named,
    chainringOptions: optionsOf({ min: 1, max: 2 }),
    cassetteOptions: optionsOf({ min: 1, max: 13 }),
    shifting: shiftingSchema,
    multiShift: multiShiftSpec.optional(),
  }),
  z.object({
    ...named,
    chainringRange: toothRange,
    cogRange: toothRange,
    shifting: z.object({ system: z.literal('none') }),
  }),
]);

export type Specification = z.infer<typeof specificationSchema>;

/** The groupsets the garage offers, from the specification files next to this module. */
export const SPECIFICATIONS: readonly Specification[] = [
  shimanoDi2,
  shimanoGrxDi2,
  sramAxs,
  sramXplrAxs,
  sramEagleAxs,
  campagnoloSuperRecordWireless,
  campagnoloEkar,
  singleSpeed,
].map((file) => specificationSchema.parse(file));

const DEFAULT_SPECIFICATION = SPECIFICATIONS[0] as Specification;

/** Every shifting mode a groupset may have; which ones it has comes from its specification. */
export const bicycleShiftModeSchema = z.enum([
  'manual',
  'semi-synchro',
  'full-synchro',
  'compensating',
  'sequential',
]);

export type BicycleShiftMode = z.infer<typeof bicycleShiftModeSchema>;

/** The shifting modes of a groupset, manual first. */
export function modesOf(spec: Specification): readonly BicycleShiftMode[] {
  const shifting = spec.shifting;
  switch (shifting.system) {
    case 'shimano-di2':
      return [
        'manual',
        ...(shifting.semiSynchro ? (['semi-synchro'] as const) : []),
        ...(shifting.semiSynchro && shifting.fullSynchro ? (['full-synchro'] as const) : []),
      ];
    case 'sram-axs':
      return [
        'manual',
        ...(shifting.compensating ? (['compensating'] as const) : []),
        ...(shifting.sequential ? (['sequential'] as const) : []),
      ];
    default:
      return ['manual'];
  }
}

/** What the rider sets in the garage; everything else comes from the specification (ADR 0060). */
export const bicycleDocumentSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    /** kg */
    mass: z.number().min(5).max(25),
    /** The id of a specification file: the groupset. */
    groupset: z.string().min(1),
    /** The id of one of its chainring options; a single-speed's chainring teeth. */
    chainrings: z.string().min(1),
    /** The id of one of its cassette options; a single-speed's cog teeth. */
    cassette: z.string().min(1),
    /** One of the groupset's modes; manual where it has not this one. */
    shiftMode: bicycleShiftModeSchema,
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
  'shimano-di2-2x12-50-34-11-34': {
    groupset: 'shimano-di2-2x12',
    chainrings: '50-34',
    cassette: '11-34',
  },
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

function defaultsOf(spec: Specification): Pick<BicycleDocument, 'chainrings' | 'cassette'> {
  return 'chainringOptions' in spec
    ? { chainrings: spec.chainringOptions.default, cassette: spec.cassetteOptions.default }
    : { chainrings: String(spec.chainringRange.default), cassette: String(spec.cogRange.default) };
}

/** A road bicycle of 10 kg (the old default of `physics-bicycle`), in 34 × 17. */
export const DEFAULT_BICYCLE: BicycleDocument = {
  name: 'My bike',
  mass: 10,
  groupset: DEFAULT_SPECIFICATION.id,
  ...defaultsOf(DEFAULT_SPECIFICATION),
  shiftMode: 'manual',
  startGear: { front: 1, rear: 7 },
};

export function specificationOf(id: string): Specification {
  return SPECIFICATIONS.find((spec) => spec.id === id) ?? DEFAULT_SPECIFICATION;
}

type Options = z.infer<ReturnType<typeof optionsOf>>;
type Range = z.infer<typeof toothRange>;

/** The teeth of the option with this id; the default option's if the groupset has no such one. */
function teethOf(options: Options, id: string): readonly number[] {
  const chosen = options.options.find((option) => option.id === id);
  return (chosen ?? options.options.find((option) => option.id === options.default))?.teeth ?? [];
}

/** A single-speed's teeth: these if they are a whole number in the range, else the default. */
function teethIn(range: Range, id: string): readonly number[] {
  const value = /^\d+$/.test(id) ? Number(id) : Number.NaN;
  return [value >= range.min && value <= range.max ? value : range.default];
}

/** The groupset and the teeth of the chainrings and the cassette the document chose. */
export function drivetrainOf(document: BicycleDocument): {
  readonly spec: Specification;
  readonly chainrings: readonly number[];
  readonly sprockets: readonly number[];
} {
  const spec = specificationOf(document.groupset);
  if ('chainringOptions' in spec) {
    return {
      spec,
      chainrings: teethOf(spec.chainringOptions, document.chainrings),
      sprockets: teethOf(spec.cassetteOptions, document.cassette),
    };
  }
  return {
    spec,
    chainrings: teethIn(spec.chainringRange, document.chainrings),
    sprockets: teethIn(spec.cogRange, document.cassette),
  };
}

/**
 * AXS sequential: the small chainring from its easiest gear while it is easier than the large
 * chainring's easiest gear in the sequence, then the large chainring from that gear on.
 */
function axsSequence(
  chainrings: readonly number[],
  sprockets: readonly number[],
  largeFromRear: number,
): readonly { readonly front: number; readonly rear: number }[] {
  const [small, large] = chainrings;
  if (small === undefined || large === undefined) {
    return [];
  }
  const from = Math.min(largeFromRear, sprockets.length);
  const switchRatio = large / (sprockets[from - 1] ?? 1);
  return [
    ...sprockets.flatMap((teeth, i) =>
      small / teeth < switchRatio ? [{ front: 1, rear: i + 1 }] : [],
    ),
    ...sprockets.slice(from - 1).map((_, i) => ({ front: 2, rear: from + i })),
  ];
}

/** The shifting as the ride uses it, in the document's mode if the groupset has it. */
function shiftingOf(
  spec: Specification,
  mode: BicycleShiftMode,
  chainrings: readonly number[],
  sprockets: readonly number[],
): Bicycle['drivetrain']['shifting'] {
  const own = modesOf(spec).includes(mode) ? mode : 'manual';
  const shifting = spec.shifting;
  switch (shifting.system) {
    case 'shimano-di2': {
      const points = shifting.fullSynchro?.shiftPoints;
      return {
        system: 'shimano-di2',
        mode: own as 'manual' | 'semi-synchro' | 'full-synchro',
        ...(shifting.semiSynchro
          ? { semiSynchroCompensation: shifting.semiSynchro.rearCompensation.sprockets }
          : {}),
        ...(points
          ? {
              fullSynchro: {
                toLarge: {
                  fromRear: points.toLargeChainring.fromRearGear,
                  toRear: points.toLargeChainring.toRearGear,
                },
                toSmall: {
                  fromRear: points.toSmallChainring.fromRearGear,
                  toRear: points.toSmallChainring.toRearGear,
                },
              },
            }
          : {}),
      };
    }
    case 'sram-axs':
      return {
        system: 'sram-axs',
        mode: own as 'manual' | 'compensating' | 'sequential',
        compensation: shifting.compensating?.rearCompensation.sprockets ?? 0,
        paddleWindow: shifting.paddleWindow,
        sequence:
          own === 'sequential' && shifting.sequential
            ? axsSequence(
                chainrings,
                sprockets,
                shifting.sequential.largeChainringFromRearGear,
              ).map((at) => ({
                ...at,
              }))
            : [],
      };
    case 'campagnolo-wireless':
    case 'campagnolo-mechanical':
      return { system: shifting.system, mode: 'manual' };
    default:
      return { system: 'none' };
  }
}

/**
 * The bicycle as a ride uses it: the document with its drivetrain's teeth and shift map. A start
 * gear outside the drivetrain is moved to its nearest end.
 */
export function resolveBicycle(document: BicycleDocument): Bicycle {
  const { spec, chainrings, sprockets } = drivetrainOf(document);
  return bicycleSchema.parse({
    name: document.name,
    mass: document.mass,
    drivetrain: {
      id: spec.id,
      chainrings,
      sprockets,
      shifting: shiftingOf(spec, document.shiftMode, chainrings, sprockets),
      ...('multiShift' in spec && spec.multiShift
        ? {
            multiShift: {
              startDelay: spec.multiShift.startDelay,
              interval: spec.multiShift.interval,
              maximum: {
                harder: spec.multiShift.maximum.harder,
                easier: spec.multiShift.maximum.easier,
              },
            },
          }
        : {}),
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

/** The makes the garage offers, in the order of the specification files. */
export const MAKES: readonly string[] = [...new Set(SPECIFICATIONS.map((spec) => spec.make))];

/** A make's groupsets, in the order of the specification files. */
export function groupsetsOf(make: string): readonly Specification[] {
  return SPECIFICATIONS.filter((spec) => spec.make === make);
}

/** A groupset's name without its make: `SRAM XPLR AXS 1 × 13` is `XPLR AXS 1 × 13`. */
export function groupsetName(spec: Specification): string {
  return spec.name.startsWith(`${spec.make} `) ? spec.name.slice(spec.make.length + 1) : spec.name;
}

type Gear = BicycleDocument['startGear'];

/** Every gear of the document's drivetrain with its ratio, chainring 1 and sprocket 1 first. */
function gearsOf(
  document: BicycleDocument,
): readonly { readonly gear: Gear; readonly ratio: number }[] {
  const { chainrings, sprockets } = drivetrainOf(document);
  return chainrings.flatMap((ring, f) =>
    sprockets.map((sprocket, r) => ({
      gear: { front: f + 1, rear: r + 1 },
      ratio: ring / sprocket,
    })),
  );
}

/** The number of distinct ratios and the easiest and hardest one, as the trainer load counts gears. */
export function gearRange(document: BicycleDocument): {
  readonly count: number;
  readonly easiest: number;
  readonly hardest: number;
} {
  const ratios = [...new Set(gearsOf(document).map((g) => g.ratio))];
  return { count: ratios.length, easiest: Math.min(...ratios), hardest: Math.max(...ratios) };
}

/**
 * The document with another drivetrain (brief 19, G8): another groupset (its default options) or
 * other options of this one. The start gear moves to the gear whose ratio is nearest to the old
 * start gear's (the first such gear, chainring 1 and sprocket 1 first); a shifting mode the new
 * groupset has not becomes manual.
 */
export function withDrivetrain(
  document: BicycleDocument,
  change: { readonly groupset: string } | Partial<Pick<BicycleDocument, 'chainrings' | 'cassette'>>,
): BicycleDocument {
  const before = gearsOf(document);
  const start = resolveBicycle(document).drivetrain.startGear;
  const ratio =
    before.find((g) => g.gear.front === start.front && g.gear.rear === start.rear)?.ratio ?? 1;
  const next: BicycleDocument =
    'groupset' in change
      ? { ...document, groupset: change.groupset, ...defaultsOf(specificationOf(change.groupset)) }
      : { ...document, ...change };
  let nearest = gearsOf(next)[0];
  for (const candidate of gearsOf(next)) {
    if (
      nearest === undefined ||
      Math.abs(candidate.ratio - ratio) < Math.abs(nearest.ratio - ratio)
    ) {
      nearest = candidate;
    }
  }
  const modes = modesOf(drivetrainOf(next).spec);
  return {
    ...next,
    startGear: nearest?.gear ?? { front: 1, rear: 1 },
    shiftMode: modes.includes(next.shiftMode) ? next.shiftMode : 'manual',
  };
}

/** What the drivetrain editor changes: the drivetrain and the gear a ride starts in (ADR 0127). */
type DrivetrainFields = Pick<BicycleDocument, 'groupset' | 'chainrings' | 'cassette' | 'shiftMode'>;

/** Whether the two documents differ in their drivetrain. */
export function drivetrainChanged(a: BicycleDocument, b: BicycleDocument): boolean {
  const fields: readonly (keyof DrivetrainFields)[] = [
    'groupset',
    'chainrings',
    'cassette',
    'shiftMode',
  ];
  return fields.some((field) => a[field] !== b[field]);
}

/**
 * The document with the default drivetrain in its default mode (ADR 0127): the start gear moves as
 * with any other drivetrain; the name and the weight stay.
 */
export function withDefaultDrivetrain(document: BicycleDocument): BicycleDocument {
  return {
    ...withDrivetrain(document, { groupset: DEFAULT_BICYCLE.groupset }),
    chainrings: DEFAULT_BICYCLE.chainrings,
    cassette: DEFAULT_BICYCLE.cassette,
    shiftMode: DEFAULT_BICYCLE.shiftMode,
  };
}

/**
 * The saved document with the editor's drivetrain (ADR 0127). The draft's start gear is taken only
 * where the teeth changed, so a gear kept by a ride that finished meanwhile stays.
 */
export function withEditedDrivetrain(
  saved: BicycleDocument,
  draft: BicycleDocument,
): BicycleDocument {
  const { groupset, chainrings, cassette, shiftMode } = draft;
  const teethChanged =
    saved.groupset !== groupset || saved.chainrings !== chainrings || saved.cassette !== cassette;
  return {
    ...saved,
    groupset,
    chainrings,
    cassette,
    shiftMode,
    ...(teethChanged ? { startGear: draft.startGear } : {}),
  };
}
