// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineService } from './services.ts';

/**
 * FTP from a ride (brief 24, ADR 0172): a ramp test's result and the FTP of the best sustained
 * power. App state beside the bus, derived from the ride's events by `ftp-detection`; never
 * recorded and never read by the simulation (AGENTS.md rule 13).
 */

/** How the FTP was found. */
export const FTP_METHODS = ['ramp', 'sustained'] as const;
export type FtpMethod = (typeof FTP_METHODS)[number];

/** The windows ridrs offers for an FTP from sustained power, in minutes; 20 by default. */
export const FTP_WINDOW_MINUTES = [20, 30] as const;
export type FtpWindowMinutes = (typeof FTP_WINDOW_MINUTES)[number];
export const DEFAULT_FTP_WINDOW_MINUTES: FtpWindowMinutes = 20;

/** A window from the athlete profile's provider is taken only within these bounds, in s (F6). */
export const PROVIDER_FTP_WINDOW = Object.freeze({ minSeconds: 600, maxSeconds: 3600 });

const wattsSchema = z.number().int().positive();

export const rideFtpTestSchema = z
  .object({
    sessionId: z.string().min(1),
    /** The FTP the ride is ridden with (`activity.athlete`), W. */
    rideFtp: wattsSchema.optional(),
    /** Only for a ride whose workout is an FTP ramp test (ADR 0173). */
    ramp: z
      .object({
        /** `before` the ramp's first step; `running` while it can still rise; `ended`, frozen. */
        state: z.enum(['before', 'running', 'ended']),
        /** The FTP if the rider stopped now (0.75 × MAP); the result once ended. */
        estimate: wattsSchema.optional(),
        /** W, the maximal aerobic power by Kuipers. */
        map: z.number().positive().optional(),
        /** 1-based: the ramp step the estimate is in. */
        step: z.number().int().positive().optional(),
        /** W, the target of the ramp step the rider is in, at the workout's intensity (ADR 0173). */
        target: wattsSchema.optional(),
        /** Of the ramp's steps. */
        steps: z.number().int().positive(),
      })
      .strict()
      .optional(),
    /** The window for an FTP from sustained power, and where it comes from. */
    window: z
      .object({ seconds: z.number().int().positive(), from: z.enum(['provider', 'ridrs']) })
      .strict(),
    /** The best mean power over the window, and its FTP; absent until the ride is that long. */
    sustained: z.object({ watts: z.number().positive(), ftp: wattsSchema }).strict().optional(),
    /** A new FTP: the better result, above the ride's FTP (F7). */
    candidate: z
      .object({
        ftp: wattsSchema,
        method: z.enum(FTP_METHODS),
        /** What was measured: the MAP of the ramp or the mean of the window, W. */
        measured: z.number().positive(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type RideFtpTest = z.infer<typeof rideFtpTestSchema>;

/** By session; owner `ftp-detection`. Only the latest ride is kept. */
export const rideFtpTestState = defineState('ride.ftp-test', rideFtpTestSchema);

/** The one key of `ftp.detection`. */
export const FTP_DETECTION_KEY = 'settings';

/** ridrs' own choice of the window and what applies with the chosen profile (F6). */
export const ftpDetectionSchema = z
  .object({
    windowMinutes: z.union([z.literal(20), z.literal(30)]),
    /** The provider's window, s, when the chosen profile has one. */
    providerSeconds: z.number().int().positive().optional(),
    /** The window the next ride uses. */
    applies: z
      .object({ seconds: z.number().int().positive(), from: z.enum(['provider', 'ridrs']) })
      .strict(),
  })
  .strict();

export type FtpDetection = z.infer<typeof ftpDetectionSchema>;

/** Owner `ftp-detection`, kept as a user setting. */
export const ftpDetectionState = defineState('ftp.detection', ftpDetectionSchema);

/** Chooses ridrs' own window; answered once it is kept. */
export const ftpDetectionSetService = defineService('ftp.detection-set', {
  request: z.object({ windowMinutes: z.union([z.literal(20), z.literal(30)]) }).strict(),
  response: z.object({}).strict(),
});
