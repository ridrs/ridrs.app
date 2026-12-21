// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { athleteProfileSchema } from './athlete.ts';
import { providerIdSchema } from './data-sources.ts';
import { defineService } from './services.ts';
import { defineUiCapability } from './ui-capabilities.ts';

/**
 * The canonical workout format `ridrs-workout`, model v2 (ADR 0081): everything ZWO, FIT, ERG,
 * MRC, TCX and intervals.icu can express. Three layers keep an import without loss: the typed
 * model (what ridrs shows, rides and edits), `extensions.<format>` (what the typed model has no
 * field for, restored by an export to the same format) and the original file, referenced by its
 * hash. Importing translates; it never converts units: watts stay watts, % FTP stays % FTP.
 * Format document: docs/formats/ridrs-workout-v1.md.
 */

export const WORKOUT_SOURCE_FORMATS = ['zwo', 'fit', 'erg', 'mrc', 'tcx', 'intervals'] as const;
export const workoutSourceFormatSchema = z.enum(WORKOUT_SOURCE_FORMATS);
export type WorkoutSourceFormat = z.infer<typeof workoutSourceFormatSchema>;

/**
 * What a source holds that the typed model has no field for, by the format it came from: JSON
 * data, opaque to every format but its own. An export to the same format restores it.
 */
export const workoutExtensionsSchema = z.partialRecord(workoutSourceFormatSchema, z.unknown());
export type WorkoutExtensions = z.infer<typeof workoutExtensionsSchema>;

export const WORKOUT_TARGET_UNITS = [
  // power
  'percent-ftp',
  'watts',
  /** The 1-based number of a power zone of the athlete profile. */
  'power-zone',
  // heart rate
  'percent-lthr',
  'percent-max-hr',
  'bpm',
  /** The 1-based number of a heart rate zone of the athlete profile. */
  'hr-zone',
  // cadence
  'rpm',
  // speed (FIT, TCX)
  'meters-per-second',
  'percent-threshold-speed',
  /** Perceived exertion, 1–10 (intervals.icu). */
  'rpe',
] as const;
export const workoutTargetUnitSchema = z.enum(WORKOUT_TARGET_UNITS);
export type WorkoutTargetUnit = z.infer<typeof workoutTargetUnitSchema>;

/** A range: "stay between". `low = high` is an exact value. */
export const workoutRangeSchema = z
  .object({ low: z.number().nonnegative(), high: z.number().nonnegative() })
  .strict();
export type WorkoutRange = z.infer<typeof workoutRangeSchema>;

/**
 * A target. A range is not a ramp: a steady target has `start` only; with `end` it is a ramp,
 * linear from `start` at the start of the step to `end` at its end.
 */
export const workoutTargetSchema = z
  .object({
    unit: workoutTargetUnitSchema,
    start: workoutRangeSchema,
    end: workoutRangeSchema.optional(),
    /** FIT `power_3s`, `_10s`, `_30s`, `_lap`: over what the target is meant. */
    averaging: z.enum(['3s', '10s', '30s', 'lap']).optional(),
  })
  .strict();
export type WorkoutTarget = z.infer<typeof workoutTargetSchema>;

export const workoutEffortSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('target'),
      primary: workoutTargetSchema,
      /** Further targets at the same time, e.g. cadence beside power. */
      secondary: z.array(workoutTargetSchema).optional(),
    })
    .strict(),
  z
    .object({
      /** No target the trainer holds (ZWO `FreeRide`). */
      kind: z.literal('free'),
      /** ZWO `FlatRoad`. */
      flatRoad: z.boolean().optional(),
      secondary: z.array(workoutTargetSchema).optional(),
    })
    .strict(),
  /** All out (ZWO `MaxEffort`). */
  z.object({ kind: z.literal('max-effort') }).strict(),
]);
export type WorkoutEffort = z.infer<typeof workoutEffortSchema>;

const comparisonSchema = z.enum(['above', 'below']);

export const workoutDurationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('time'), seconds: z.number().nonnegative() }).strict(),
  z.object({ kind: z.literal('distance'), meters: z.number().nonnegative() }).strict(),
  /** FIT calories. */
  z.object({ kind: z.literal('energy'), kilocalories: z.number().nonnegative() }).strict(),
  /** Until the lap button. */
  z.object({ kind: z.literal('open') }).strict(),
  /** Until a value is above or below a bound, e.g. FIT `hr_less_than`. */
  z
    .object({
      kind: z.literal('until'),
      unit: workoutTargetUnitSchema,
      comparison: comparisonSchema,
      value: z.number(),
    })
    .strict(),
]);
export type WorkoutDuration = z.infer<typeof workoutDurationSchema>;

/** The FIT intensity enum. */
export const WORKOUT_INTENSITIES = [
  'warm-up',
  'active',
  'interval',
  'rest',
  'recovery',
  'cool-down',
  'other',
] as const;
export const workoutIntensitySchema = z.enum(WORKOUT_INTENSITIES);
export type WorkoutIntensity = z.infer<typeof workoutIntensitySchema>;

/** A text shown during a step (ZWO `textevent`, MRC `[COURSE TEXT]`), from its start. */
export const workoutCueSchema = z
  .object({
    offsetSeconds: z.number().nonnegative(),
    durationSeconds: z.number().nonnegative().optional(),
    text: z.string(),
  })
  .strict();
export type WorkoutCue = z.infer<typeof workoutCueSchema>;

/** How a repeat ends: after a count, or like a FIT `repeat_until_*` step. */
export const workoutRepeatUntilSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('count'), reps: z.number().int().positive() }).strict(),
  z.object({ kind: z.literal('time'), seconds: z.number().nonnegative() }).strict(),
  z.object({ kind: z.literal('distance'), meters: z.number().nonnegative() }).strict(),
  z.object({ kind: z.literal('energy'), kilocalories: z.number().nonnegative() }).strict(),
  z
    .object({
      kind: z.literal('condition'),
      unit: workoutTargetUnitSchema,
      comparison: comparisonSchema,
      value: z.number(),
    })
    .strict(),
]);
export type WorkoutRepeatUntil = z.infer<typeof workoutRepeatUntilSchema>;

export interface WorkoutInterval {
  readonly kind: 'interval';
  /** Stable within the workout: the editor, the player and the sync refer to steps by it. */
  readonly id: string;
  /** FIT `wkt_step_name`, an intervals.icu section or step text. */
  readonly name?: string;
  /** FIT `notes`, TCX `Notes`. */
  readonly notes?: string;
  readonly intensity?: WorkoutIntensity;
  readonly duration: WorkoutDuration;
  readonly effort: WorkoutEffort;
  readonly cues?: readonly WorkoutCue[];
  readonly extensions?: WorkoutExtensions;
}

/**
 * A song that plays during a repeat (a tabata of the public catalog of ridrs Workouts): a YouTube
 * video whose intervals the repeat follows. `leadInSeconds` is how long the song plays before its
 * first work interval; the song starts that long before the repeat, so its intervals and the
 * repeat's run in sync.
 */
export const workoutMusicSchema = z
  .object({
    kind: z.literal('youtube'),
    videoId: z.string().regex(/^[\w-]{11}$/),
    title: z.string().optional(),
    leadInSeconds: z.number().nonnegative(),
    durationSeconds: z.number().positive().optional(),
  })
  .strict();
export type WorkoutMusic = z.infer<typeof workoutMusicSchema>;

/** The special steps the editor builds: a tabata is 8 × (20 s work, 10 s rest) without the last rest. */
export const WORKOUT_REPEAT_PRESETS = ['tabata'] as const;
export type WorkoutRepeatPreset = (typeof WORKOUT_REPEAT_PRESETS)[number];

export interface WorkoutRepeat {
  readonly kind: 'repeat';
  readonly id: string;
  readonly until: WorkoutRepeatUntil;
  readonly steps: readonly WorkoutStep[];
  /**
   * A counted repeat leaves out its last step in its last round: the rest before what follows.
   * Ignored for a repeat that ends otherwise, or that has fewer than two steps.
   */
  readonly skipLastRest?: boolean;
  /** The special step this repeat was built as, for the editor and the HUD. */
  readonly preset?: WorkoutRepeatPreset;
  readonly music?: WorkoutMusic;
  readonly extensions?: WorkoutExtensions;
}

export type WorkoutStep = WorkoutInterval | WorkoutRepeat;

export const workoutIntervalSchema = z
  .object({
    kind: z.literal('interval'),
    id: z.string().min(1),
    name: z.string().optional(),
    notes: z.string().optional(),
    intensity: workoutIntensitySchema.optional(),
    duration: workoutDurationSchema,
    effort: workoutEffortSchema,
    cues: z.array(workoutCueSchema).optional(),
    extensions: workoutExtensionsSchema.optional(),
  })
  .strict();

export const workoutStepSchema: z.ZodType<WorkoutStep> = z.lazy(() =>
  z.union([workoutIntervalSchema, workoutRepeatSchema]),
);

export const workoutRepeatSchema: z.ZodType<WorkoutRepeat> = z.lazy(() =>
  z
    .object({
      kind: z.literal('repeat'),
      id: z.string().min(1),
      until: workoutRepeatUntilSchema,
      steps: z.array(workoutStepSchema),
      skipLastRest: z.boolean().optional(),
      preset: z.enum(WORKOUT_REPEAT_PRESETS).optional(),
      music: workoutMusicSchema.optional(),
      extensions: workoutExtensionsSchema.optional(),
    })
    .strict(),
);

export const WORKOUT_FOCUSES = [
  'recovery',
  'endurance',
  'tempo',
  'sweet-spot',
  'threshold',
  'vo2max',
  'anaerobic',
  'sprint',
  'test',
] as const;

export const WORKOUT_SOURCE_KINDS = ['builtin', 'user', 'imported', 'provider'] as const;

/** Where a workout came from. */
export const workoutSourceSchema = z
  .object({
    kind: z.enum(WORKOUT_SOURCE_KINDS),
    format: workoutSourceFormatSchema.optional(),
    fileName: z.string().optional(),
    /** The hash of the original file's bytes, kept as an app file (provenance). */
    originalHash: z.string().optional(),
    /** ISO 8601. */
    importedAt: z.string().optional(),
  })
  .strict();
export type WorkoutSource = z.infer<typeof workoutSourceSchema>;

export const WORKOUT_FORMAT = 'ridrs-workout';
export const WORKOUT_FORMAT_VERSION = 1;

/** A cycling workout in the canonical format: a file of its own, or part of a library. */
/**
 * A workout that is a test as well as a workout (ADR 0173): its steps stay an ordinary workout,
 * which every format exports; the test says what ridrs does beyond them. `ftp-ramp`: the ramp
 * begins at the top-level step `rampFrom` and runs on while the steps rise by the same watts at
 * the same length. ridrs starts it from the athlete's FTP (the stored watts are the ramp without
 * one), shows the FTP the rider would have if they stopped now, and goes on with the step after
 * the ramp once the rider can no longer hold it.
 */
export const workoutTestSchema = z
  .object({ kind: z.literal('ftp-ramp'), rampFrom: z.string().min(1) })
  .strict();
export type WorkoutTest = z.infer<typeof workoutTestSchema>;

export const workoutSchema = z
  .object({
    format: z.literal(WORKOUT_FORMAT),
    version: z.literal(WORKOUT_FORMAT_VERSION),
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().optional(),
    /** Cycling only: an import refuses other sports. */
    sport: z.enum(['ride', 'virtual-ride']),
    /** FIT `sub_sport`, e.g. `indoor_cycling`. */
    subSport: z.string().optional(),
    /** Required for built-in workouts, with `license`. */
    author: z.string().optional(),
    /** An SPDX identifier. */
    license: z.string().optional(),
    /** ZWO category, an intervals.icu folder. */
    category: z.string().optional(),
    subcategory: z.string().optional(),
    tags: z.array(z.string()).optional(),
    focus: z.enum(WORKOUT_FOCUSES).optional(),
    /** A workout that is a test too: how ridrs rides it beyond its steps (ADR 0173). */
    test: workoutTestSchema.optional(),
    /** W, the `FTP=` of an ERG or MRC header: information only, nothing is converted with it. */
    referenceFtp: z.number().positive().optional(),
    /** What the source states about itself; ridrs derives its own values. */
    declared: z
      .object({
        durationSeconds: z.number().nonnegative().optional(),
        trainingLoad: z.number().nonnegative().optional(),
        intensityFactor: z.number().nonnegative().optional(),
      })
      .strict()
      .optional(),
    source: workoutSourceSchema,
    steps: z.array(workoutStepSchema),
    extensions: workoutExtensionsSchema.optional(),
  })
  .strict();
export type Workout = z.infer<typeof workoutSchema>;

/**
 * A workout template, format `ridrs-workout-template` version 2 (ADR 0174,
 * docs/formats/ridrs-workout-template-v2.md): what a workout is at any length within its range,
 * with its texts and its script. Here only its frame is checked; `compileTemplate` of
 * `@ridrs/workout` reads the blocks and says what is wrong with them, by path.
 */
export const workoutTemplateFileSchema = z
  .object({
    format: z.literal('ridrs-workout-template'),
    version: z.number().int().positive(),
    id: z.string().min(1),
    name: z.string().min(1),
    blocks: z.array(z.record(z.string(), z.unknown())).min(1),
  })
  .catchall(z.unknown());
export type WorkoutTemplateFile = z.infer<typeof workoutTemplateFileSchema>;

/** A length in whole seconds, chosen for a workout template (ADR 0174). */
export const templateDurationSchema = z.number().int().positive();

/** How much the chart shows (ADR 0083, structured-workouts.md section 5.1). */
export const WORKOUT_CHART_VARIANTS = ['micro', 'mini', 'full', 'edit', 'hud'] as const;

/**
 * Draws a workout: `ui.workout-chart`, provided by `ui-workout-chart`. The athlete only colours
 * and labels (zones, watts beside %); nothing is converted. In the HUD, `progressSeconds` is read
 * from the bus by the consumer and only passed on.
 */
export const workoutChartCapability = defineUiCapability('ui.workout-chart', {
  input: z
    .object({
      workout: workoutSchema,
      athlete: athleteProfileSchema
        .pick({ ftp: true, lthr: true, maxHeartRate: true, powerZones: true, heartRateZones: true })
        .partial()
        .optional(),
      variant: z.enum(WORKOUT_CHART_VARIANTS),
      /** Compact previews may compare prescribed relative power even without a personal FTP. */
      intensityColours: z.boolean().optional(),
      progressSeconds: z.number().nonnegative().optional(),
      /** The id of the step shown as selected. */
      selectedStep: z.string().optional(),
    })
    .strict(),
  output: {
    /** A step got the focus (`full`) or was selected (`edit`). */
    'step-focused': z.object({ stepId: z.string() }).strict(),
    /**
     * A handle of the `edit` chart was dragged (structured-workouts.md, section 12): the new
     * length of the step in seconds (snapped to 15 s) and/or the new power of its start and/or end
     * in the unit of the step's own target (snapped to 1 %, or 1 W). `done` is false while the
     * pointer moves and true once with the final value when it is released, so a consumer can
     * make one undo step of a drag. The chart never changes the workout itself.
     */
    'step-changed': z
      .object({
        stepId: z.string(),
        durationSeconds: z.number().positive().optional(),
        power: z
          .object({
            start: z.number().nonnegative().optional(),
            end: z.number().nonnegative().optional(),
          })
          .strict()
          .optional(),
        done: z.boolean(),
      })
      .strict(),
  },
});

/**
 * The details of one workout: `ui.workout-details`, provided by `ui-workout-details` (ADR 0083).
 * The input says *which* workout, never the workout itself: an entry of a provider's library or a
 * planned entry of a provider's calendar. The provider reads it, the athlete profile and the
 * language from the app state, so the details stay current while shown. `back`: the rider left
 * the details; the consumer closes them and gives the focus back. `plan`: the rider wants the
 * library workout on a day; a consumer with a calendar asks for one.
 */
export const workoutDetailsCapability = defineUiCapability('ui.workout-details', {
  input: z.discriminatedUnion('kind', [
    z
      .object({ kind: z.literal('library'), from: providerIdSchema, workoutId: z.string().min(1) })
      .strict(),
    z
      .object({ kind: z.literal('planned'), from: providerIdSchema, id: z.string().min(1) })
      .strict(),
  ]),
  output: {
    back: z.object({}).strict(),
    /**
     * Plan the shown library workout (ADR 0174): the consumer asks for a day. A template at the
     * length the details show; absent: its usual length.
     */
    plan: z.object({ durationSeconds: z.number().int().positive().optional() }).strict(),
  },
});

export type WorkoutDetailsSubject = z.infer<typeof workoutDetailsCapability.input>;

/**
 * The workout editor (structured-workouts.md, section 12; a workbench screen, ADR 0080):
 * `ui.workout-editor`, provided by `ui-workout-editor`. The input says what to edit: a new
 * workout, an own workout of a library, or a copy of any library workout (built-in workouts are
 * only edited as a copy). The editor saves through `training.library.save` of the `ridrs` library
 * itself; `saved` names the workout it saved, `closed` asks the consumer to close it.
 */
export const workoutEditorCapability = defineUiCapability('ui.workout-editor', {
  input: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('new') }).strict(),
    z
      .object({ kind: z.literal('edit'), from: providerIdSchema, workoutId: z.string().min(1) })
      .strict(),
    z
      .object({
        kind: z.literal('copy'),
        from: providerIdSchema,
        workoutId: z.string().min(1),
        /** A template copied at this length (ADR 0174); absent: its usual length. */
        durationSeconds: z.number().int().positive().optional(),
      })
      .strict(),
  ]),
  output: {
    saved: z.object({ workoutId: z.string().min(1) }).strict(),
    closed: z.object({}).strict(),
  },
});

export type WorkoutEditorSubject = z.infer<typeof workoutEditorCapability.input>;

/**
 * The export of a workout (structured-workouts.md, section 9; a workbench screen, ADR 0080):
 * `ui.workout-export`, provided by `ui-workout-export`. The input says which library workout; the
 * provider shows the formats, the conversions and losses as warnings before saving, and saves
 * through `files.save`. `closed` asks the consumer to close it.
 */
export const workoutExportCapability = defineUiCapability('ui.workout-export', {
  input: z.object({ from: providerIdSchema, workoutId: z.string().min(1) }).strict(),
  output: { closed: z.object({}).strict() },
});

/**
 * The elevation profile of a route (docs/ideas/ui-capabilities.md, section 3.2):
 * `ui.route-profile`, provided by `ui-route-profile`. The host says which route; the provider
 * reads its elevations itself. `card` for cards, `full` for details, `panel` for a
 * compact profile that fills its container and marks its summits, as in the briefing.
 */
export const routeProfileCapability = defineUiCapability('ui.route-profile', {
  input: z
    .object({
      /** An offer id or a world route, as `ui-area-ride` names routes. */
      route: z.string().min(1),
      variant: z.enum(['card', 'full', 'panel']),
      /**
       * A route that is no offer yet, such as a package dragged onto the window (ADR 0093): its
       * title and elevations, which the provider then takes instead of the offer's.
       */
      preview: z
        .object({ title: z.string().min(1), sparkline: z.array(z.number()).min(2) })
        .strict()
        .optional(),
    })
    .strict(),
});

/**
 * The choice of the briefing before a ride (structured-workouts.md, section 11): app state, a
 * draft until "Go" makes it part of the ride (`activity.start-requested`). Key `fixed`: what the
 * way into the briefing decided; key `last`: the last choice, so that Enter, Enter starts the
 * usual ride. Owned by the briefing's host side, written through `ride.briefing-set`.
 */
export const rideBriefingSchema = z
  .object({
    world: z
      .object({ landscape: z.string().min(1), route: z.string().min(1).optional() })
      .strict()
      .nullable() // Explicitly ride without a route, regardless of the previous choice.
      .optional(),
    workout: z
      .discriminatedUnion('kind', [
        z.object({ kind: z.literal('none') }).strict(),
        // A saved ride can outlive its calendar entry. Targets already have the original watts.
        z.object({ kind: z.literal('recorded'), workout: workoutSchema }).strict(),
        z
          .object({
            kind: z.literal('library'),
            from: providerIdSchema,
            workoutId: z.string().min(1),
            /** The length chosen for a template (ADR 0174); absent: its usual length. */
            durationSeconds: templateDurationSchema.optional(),
          })
          .strict(),
        z
          .object({ kind: z.literal('planned'), from: providerIdSchema, id: z.string().min(1) })
          .strict(),
      ])
      .optional(),
    /** The garage's name of the bicycle. */
    bicycle: z.string().min(1).optional(),
  })
  .strict();

export type RideBriefing = z.infer<typeof rideBriefingSchema>;

export const rideBriefingState = defineState('ride.briefing', rideBriefingSchema);

/**
 * Writes one key of `ride.briefing`, which the briefing's host side owns (ADR 0068): UI plugins
 * cannot write app state themselves. Key `fixed`: what the way into the briefing has decided (a
 * workout, a route), written by that way in before it opens the briefing; `{}` fixes nothing. Key
 * `last`: the choice the briefing remembers for the next ride, written by the briefing at its start.
 */
export const rideBriefingSetService = defineService('ride.briefing-set', {
  request: z.object({ key: z.string().min(1), briefing: rideBriefingSchema }).strict(),
  response: z.object({}).strict(),
  keyedBy: rideBriefingState,
});
