// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineState } from './app-state.ts';

/** Seconds spent at each whole value (watts or bpm, as a string key); missing readings are not in it. */
const secondsAtSchema = z.record(z.string().regex(/^\d+$/), z.number().nonnegative());

/** One value per bucket of the chart; `null` where the bucket has no reading (a gap, never a zero). */
const seriesValuesSchema = z.array(z.number().nonnegative().nullable());

/**
 * The ride so far, as the ride menu shows it (ADR 0147): app state beside the bus, derived from
 * the ride's events, never recorded and never read by the simulation (AGENTS.md rule 13). Keyed
 * by the session; owner `ride-summary`. A value it cannot know is absent, never 0.
 */
export const rideSummarySchema = z
  .object({
    sessionId: z.string().min(1),
    /** ms the ride ran, its pauses left out. */
    rideTimeMs: z.number().nonnegative(),
    /** m, the ride's odometer (`physics.state`); absent without physics. */
    distance: z.number().nonnegative().optional(),
    skipped: z.number().positive().optional(),
    jumps: z.number().int().positive().optional(),
    /** m climbed along the road (`physics.state`); absent without physics. */
    ascent: z.number().nonnegative().optional(),
    /** The FTP the ride is ridden with (`activity.athlete`), W. */
    ftp: z.number().positive().optional(),
    /** Time at each whole watt that had a power reading; 0 W is a reading, a lost sensor is not. */
    powerSeconds: secondsAtSchema,
    /** Time at each whole bpm that had a heart rate reading. */
    heartRateSeconds: secondsAtSchema,
    /** W, the mean over the time with a power reading. */
    averagePower: z.number().nonnegative().optional(),
    /** W, of the seconds with a power reading (Coggan, `normalizedPower` of `@ridrs/workout`). */
    normalizedPower: z.number().nonnegative().optional(),
    /** NP / FTP. */
    intensityFactor: z.number().nonnegative().optional(),
    /** TSS: h × IF² × 100 over the time with a power reading. */
    trainingLoad: z.number().nonnegative().optional(),
    /** kcal burnt, estimated from the work done (1 kJ of work ≈ 1 kcal at 24 % efficiency). */
    energy: z.number().nonnegative().optional(),
    /** rpm, the mean over the time pedalled (cadence above 0). */
    averageCadence: z.number().nonnegative().optional(),
    /** Best rolling mean power (W) over contiguous ride seconds (`5s`, `1m`, `5m`, `20m`). */
    peakPower: z
      .object({
        s5: z.number().nonnegative().optional(),
        m1: z.number().nonnegative().optional(),
        m5: z.number().nonnegative().optional(),
        m20: z.number().nonnegative().optional(),
      })
      .strict()
      .optional(),
    /** Aerobic decoupling (`Pw:Hr` drift %) between the first and second halves of paired seconds. */
    aerobicDecoupling: z.number().optional(),
    /** % ratio of actual power to target power over the ride time with both. */
    targetCompliance: z.number().nonnegative().optional(),
    /**
     * The ride as a chart: each value the mean of a bucket of `bucketMs` of ride time, the first
     * bucket from the start. Buckets widen as the ride gets long, so there are never many.
     */
    series: z
      .object({
        bucketMs: z.number().int().positive(),
        power: seriesValuesSchema,
        heartRate: seriesValuesSchema,
        /** The target power that was set at the time (ERG or the workout); `null` without one. */
        targetPower: seriesValuesSchema,
      })
      .strict(),
  })
  .strict();

export type RideSummary = z.infer<typeof rideSummarySchema>;

/** The ride so far, by session; owner `ride-summary`. */
export const rideSummaryState = defineState('ride.summary', rideSummarySchema);
