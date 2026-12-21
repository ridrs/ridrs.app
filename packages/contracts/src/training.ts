// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { rideWorldSchema } from './activity.ts';
import { defineState } from './app-state.ts';
import { defineDataType, providerIdSchema } from './data-sources.ts';
import { rideSummarySchema } from './ride-summary.ts';
import { defineService } from './services.ts';
import { workoutSchema, workoutStepSchema, workoutTemplateFileSchema } from './workout.ts';

/**
 * The rider's planning services (ADR 0048): their account, their uploads and the planned workouts
 * of the calendar. Named after the domain, not the service: `service` says where the data came
 * from. No payload ever carries a token.
 */

/** A planning service is a provider (ADR 0075): its id is a provider id. */
export const trainingServiceSchema = providerIdSchema;
export type TrainingService = z.infer<typeof trainingServiceSchema>;

export const TRAINING_UPLOAD_STATES = ['uploading', 'uploaded', 'failed'] as const;

export const TRAINING_UPLOAD_REASONS = [
  /** No account is connected. */
  'not-connected',
  /** The token was rejected (401 or 403); the account asks to connect again. */
  'token-rejected',
  'unreachable',
  /** The service answered with an error; the file stays on this device. */
  'rejected',
] as const;

export const trainingUploadSchema = z
  .object({
    service: trainingServiceSchema,
    sessionId: z.string().min(1),
    state: z.enum(TRAINING_UPLOAD_STATES),
    reason: z.enum(TRAINING_UPLOAD_REASONS).optional(),
  })
  .strict();
export type TrainingUpload = z.infer<typeof trainingUploadSchema>;

/** How the upload of a ride goes, by `uploadKey(service, sessionId)` (ADR 0068, ADR 0116). */
export const trainingUploadState = defineState('training.upload', trainingUploadSchema);

/** Key of a ride's upload in `training.upload`, scoped per service so multiple upload plugins coexist. */
export const uploadKey = (service: string, sessionId: string): string => `${service}:${sessionId}`;

export const TRAINING_ACCOUNT_STATES = [
  'disconnected',
  'connecting',
  'connected',
  'failed',
] as const;

export const TRAINING_ACCOUNT_REASONS = [
  'sign-in-cancelled',
  'sign-in-rejected',
  'token-rejected',
  'unreachable',
  /** The service answered 429 (too many requests): nothing is sent until its `Retry-After` has passed. */
  'rate-limited',
] as const;

export const trainingAccountSchema = z
  .object({
    service: trainingServiceSchema,
    /** Human-readable provider name (e.g. "intervals.icu", "Strava"); defaults to `service`. */
    label: z.string().min(1).optional(),
    state: z.enum(TRAINING_ACCOUNT_STATES),
    athleteName: z.string().optional(),
    reason: z.enum(TRAINING_ACCOUNT_REASONS).optional(),
  })
  .strict();
export type TrainingAccount = z.infer<typeof trainingAccountSchema>;

/** The rider's account of each planning service, by the service (`intervals.icu`; ADR 0068). */
export const trainingAccountState = defineState('training.account', trainingAccountSchema);

export const plannedWorkoutSchema = z
  .object({
    id: z.string().min(1),
    /** The rider's local date, `YYYY-MM-DD`. */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    name: z.string(),
    sport: z.enum(['ride', 'virtual-ride']),
    description: z.string().optional(),
    durationSeconds: z.number().nonnegative().optional(),
    trainingLoad: z.number().nonnegative().optional(),
    /** The structure in the canonical model (ADR 0081); empty when the source has none. */
    steps: z.array(workoutStepSchema),
    /**
     * The library workout the entry was planned from (structured-workouts.md, section 10): its
     * future, unridden entries follow when that workout changes. Absent for an entry made or
     * changed in the calendar's own service, which ridrs never silently overwrites.
     */
    library: z
      .object({
        from: providerIdSchema,
        workoutId: z.string().min(1),
        /** The length a template was planned at (ADR 0174); absent: its usual length. */
        durationSeconds: z.number().int().positive().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type PlannedWorkout = z.infer<typeof plannedWorkoutSchema>;

/**
 * A workout of a library (ADR 0075): what a planned workout has, without a date. `workout` is the
 * whole canonical workout (ADR 0081) where the provider has it (the ridrs library, imported
 * workouts): its metadata, extensions and source, for the details and every export. Then `steps`
 * are its steps.
 */
export const libraryWorkoutSchema = plannedWorkoutSchema
  .omit({ date: true, library: true })
  .extend({
    folder: z.string().optional(),
    workout: workoutSchema.optional(),
    /** The template the workout is at its usual length (ADR 0174): it can be ridden at other lengths. */
    template: workoutTemplateFileSchema.optional(),
  })
  .strict();
export type LibraryWorkout = z.infer<typeof libraryWorkoutSchema>;

/**
 * The workouts of a provider's library. A writable library (the `ridrs` library on this device)
 * keeps the rider's own and imported workouts: `save` adds a workout or replaces the one with its
 * id, with the bytes of the imported file kept as provenance (ADR 0081, layer 3); `remove` takes
 * one out. Built-in workouts are read only: saving one under its id is refused, "Edit" saves a copy.
 */
export const trainingLibraryType = defineDataType(
  'training.library',
  z.object({ workouts: z.array(libraryWorkoutSchema) }).strict(),
  {
    save: z
      .object({
        workout: workoutSchema,
        /** The imported file, base64: kept as an app file and referenced by `workout.source.originalHash`. */
        original: z
          .object({ fileName: z.string().min(1), data: z.string().min(1) })
          .strict()
          .optional(),
      })
      .strict(),
    remove: z.object({ workoutId: z.string().min(1) }).strict(),
  },
);

/** Topic `training.library`, keyed by provider. */
export const trainingLibraryState = trainingLibraryType.topic;

/**
 * The planned workouts of a provider (ADR 0075): the data type `training.calendar`, keyed by the
 * provider. The athlete of a service is its `athlete.profile`, not part of the calendar.
 */
export const trainingCalendarSchema = z
  .object({
    /**
     * Planned cycling workouts in date order. They can begin before today: a provider holds the
     * days it read, the next two weeks and the months the rider paged to (ADR 0088).
     */
    workouts: z.array(plannedWorkoutSchema),
  })
  .strict();
export type TrainingCalendar = z.infer<typeof trainingCalendarSchema>;

const localDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * The calendar as a data type: one chosen source, written by `training.calendar.plan` (a library
 * workout of the provider `from`, with its steps, on a day, a template at a chosen length), `.move` and `.remove`. The key of a
 * call is the provider of the calendar.
 */
export const trainingCalendarType = defineDataType('training.calendar', trainingCalendarSchema, {
  plan: z
    .object({
      date: localDateSchema,
      workoutId: z.string().min(1),
      from: providerIdSchema,
      /** A template planned at this length (ADR 0174); absent: its usual length. */
      durationSeconds: z.number().int().positive().optional(),
    })
    .strict(),
  move: z.object({ id: z.string().min(1), date: localDateSchema }).strict(),
  remove: z.object({ id: z.string().min(1) }).strict(),
});

/** Topic `training.calendar`, keyed by provider. */
export const trainingCalendarState = trainingCalendarType.topic;

export const trainingLibrarySaveService = trainingLibraryType.writes.save;
export const trainingLibraryRemoveService = trainingLibraryType.writes.remove;

export const trainingCalendarPlanService = trainingCalendarType.writes.plan;
export const trainingCalendarMoveService = trainingCalendarType.writes.move;
export const trainingCalendarRemoveService = trainingCalendarType.writes.remove;

/**
 * Hands the calendar of ridrs on this device to its owner: the Training area keeps its entries in
 * its client module, and the owner of the key `ridrs` of `training.calendar` (its host side)
 * publishes them. `workouts` are the entries of kind workout on their dates (ADR 0075).
 */
export const trainingCalendarHandOverService = defineService('training.calendar.hand-over', {
  request: z.object({ workouts: z.array(plannedWorkoutSchema) }).strict(),
  response: z.object({}).strict(),
});

/**
 * A ride that was done (ADR 0076): what the Training area shows in a day's "Done" column. The
 * same ride can be known by several providers (a ride of ridrs that was uploaded to intervals.icu),
 * so a reader merges them by `externalId` and by the start time.
 */
export const completedWorkoutSchema = z
  .object({
    id: z.string().min(1),
    /** The rider's local date, `YYYY-MM-DD`. */
    date: localDateSchema,
    /** When the ride started, epoch ms; the merge of providers matches rides by it. */
    startedAt: z.number().optional(),
    name: z.string(),
    sport: z.enum(['ride', 'virtual-ride']),
    durationSeconds: z.number().nonnegative().optional(),
    trainingLoad: z.number().nonnegative().optional(),
    /** The id of the ridrs session the ride was recorded in, when the provider knows it. */
    externalId: z.string().min(1).optional(),
    /** Worlds ridden, including changes of route. Missing until indexed, empty for a free ride. */
    worlds: z.array(rideWorldSchema).optional(),
    /** The planned entry the ride rode, when the provider knows it: the calendar matches them by it. */
    planned: z
      .object({ provider: providerIdSchema, id: z.string().min(1) })
      .strict()
      .optional(),
  })
  .strict();
export type CompletedWorkout = z.infer<typeof completedWorkoutSchema>;

/**
 * The rides a provider has done, newest last: the data type `training.history`. Unlike the
 * calendar it is not one chosen source: every provider that offers it adds to what the area
 * shows (ADR 0076). `remove` deletes a ride the provider has (its `id` there): a ride known by
 * several providers is removed from each.
 */
export const trainingHistoryType = defineDataType(
  'training.history',
  z.object({ workouts: z.array(completedWorkoutSchema) }).strict(),
  { remove: z.object({ id: z.string().min(1) }).strict() },
);

/** Topic `training.history`, keyed by provider. */
export const trainingHistoryState = trainingHistoryType.topic;

/** Request the local route index. Results arrive in training.history without delaying startup. */
export const trainingHistoryRoutesService = defineService('training.history.routes', {
  request: z.object({}).strict(),
  response: z.object({}).strict(),
});

const historyRide = z.object({ id: z.string().min(1) }).strict();
const readings = z.array(z.number().nullable());
const rideAnalysisSchema = z
  .object({
    summary: rideSummarySchema,
    world: rideWorldSchema.optional(),
    workout: workoutSchema.optional(),
    /** World positions on the same active clock as the graphs. A new segment starts after a course change. */
    positions: z.array(
      z
        .object({
          second: z.number().nonnegative(),
          latitude: z.number().min(-90).max(90),
          longitude: z.number().min(-180).max(180),
          segment: z.number().int().nonnegative(),
        })
        .strict(),
    ),
    /** One mean per active second, including a partial final second. Speed in km/h. */
    tracks: z
      .object({
        power: readings,
        target: readings,
        heartRate: readings,
        cadence: readings,
        speed: readings,
      })
      .strict(),
    intervals: z.array(
      z
        .object({
          index: z.number().int().nonnegative(),
          from: z.number().nonnegative(),
          to: z.number().nonnegative(),
          target: z.number().nullable(),
          actual: z.number().nullable(),
        })
        .strict(),
    ),
  })
  .strict();

export type RideAnalysis = z.infer<typeof rideAnalysisSchema>;

export const trainingHistoryDetailService = defineService('training.history.detail', {
  request: historyRide,
  response: rideAnalysisSchema,
});

/** A single sealed file per request. Closing the page stops the scan. */
export const trainingHistoryPeaksService = defineService('training.history.peaks', {
  request: historyRide,
  response: z.object({ peaks: rideSummarySchema.shape.peakPower }).strict(),
});

export const trainingHistoryFitService = defineService('training.history.fit', {
  request: historyRide,
  response: z.object({ data: z.string() }).strict(),
});

export const trainingHistoryRemoveService = trainingHistoryType.writes.remove;

/** Calls for an account: `key` is the service, routed to the plugin that owns its account. */
const accountRequest = z.object({ key: z.string().min(1) }).strict();
const done = z.object({}).strict();

/**
 * Connects the account: the service's sign-in opens in the system browser. Answers once the
 * sign-in started; how it goes is the account's state.
 */
export const trainingConnectService = defineService('training.connect', {
  request: accountRequest,
  response: done,
  keyedBy: trainingAccountState,
});

/** Disconnects: the token is revoked and forgotten, the plan cleared. */
export const trainingDisconnectService = defineService('training.disconnect', {
  request: accountRequest,
  response: done,
  keyedBy: trainingAccountState,
});

/** Loads the plan again. */
export const trainingRefreshService = defineService('training.refresh', {
  request: accountRequest,
  response: done,
  keyedBy: trainingAccountState,
});

/**
 * Loads the library of the service when it is not there or older than a day (ADR 0078, with the
 * drafts): the library is read only while it is shown, not at start. Answers once the work
 * started; a fresh library costs no request.
 */
export const trainingLibraryLoadService = defineService('training.library.load', {
  request: accountRequest,
  response: done,
  keyedBy: trainingAccountState,
});

/** The longest span `training.range.load` reads at once: the six weeks a month can show. */
export const TRAINING_RANGE_MAX_DAYS = 42;

/**
 * Loads the planned workouts and the rides done of the days `oldest` to `newest` (the rider's
 * local dates, at most `TRAINING_RANGE_MAX_DAYS` days) into the service's `training.calendar` and
 * `training.history` (ADR 0088): the large calendar asks for the weeks of the month it shows. A
 * span read in the last 15 minutes costs no request (ADR 0078). Answers once the work started;
 * the data follows in the states.
 */
export const trainingRangeLoadService = defineService('training.range.load', {
  request: accountRequest
    .extend({ oldest: localDateSchema, newest: localDateSchema })
    .strict()
    .refine((range) => range.oldest <= range.newest, { message: '`oldest` is after `newest`' }),
  response: done,
  keyedBy: trainingAccountState,
});

/**
 * Uploads a ride's FIT file (`file`) to the service as a done activity, with an optional ride
 * `name`. Answers once the upload started; how it goes is `uploadKey(service, sessionId)` of
 * `training.upload`.
 */
export const trainingUploadService = defineService('training.upload', {
  request: accountRequest
    .extend({
      sessionId: z.string().min(1),
      file: z.string().min(1),
      name: z.string().min(1).optional(),
    })
    .strict(),
  response: done,
  keyedBy: trainingAccountState,
});
