// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  AthleteProfile,
  CompletedWorkout,
  LibraryWorkout,
  PlannedWorkout,
} from '@ridrs/contracts';
import { type AccountSession, localDate, type ReadSpan } from '@ridrs/remote-provider';
import type { Link } from './sync.ts';

/** The public OAuth client "Ridrs.APP" (ADR 0048): configuration, not a secret. */
export const CLIENT_ID = '1697';
/**
 * The OAuth scopes (names and their `:READ`/`:WRITE` form confirmed on intervals.icu's OAuth
 * support thread, https://forum.intervals.icu/t/intervals-icu-oauth-support/2759; WRITE includes
 * READ). `WELLNESS` reads and writes the weight, `SETTINGS` writes the FTP, `CALENDAR` reads and
 * writes the planned workouts, `LIBRARY` reads the workout library. A token from before lacks them: the wellness read gets 403, which only leaves
 * the weight of the athlete in its place, the library read gets 403, which leaves the library
 * unavailable, and a write gets 403, which asks the rider to connect again.
 */
export const SCOPES = 'SETTINGS:WRITE,CALENDAR:WRITE,WELLNESS:WRITE,LIBRARY:READ,ACTIVITY:WRITE';
export const SITE = 'https://intervals.icu';
export const CALLBACK_PATH = '/oauth/callback';
/** The redirect URI of the relay, registered with the OAuth client: it bounces to `ridrs://oauth/intervals`. */
export const RELAY_CALLBACK_PATH = '/intervals/oauth/callback';
/** The planned workouts of today and the next 13 days, and of the 13 days before (ADR 0123). */
export const PLAN_DAYS = 14;
export const TOKEN_KEY = 'intervals-icu.token';
export const CACHE_FILE = 'training/intervals-icu-plan.json';
export const SERVICE = 'intervals.icu';
export const LABEL = 'intervals.icu';

/** How many days of done rides are read. */
const HISTORY_DAYS = 14;

/**
 * The planned workouts a start reads: today and the next 13 days, and the 13 days before, as the
 * rides are read: a missed workout can be caught up, and the ride that did it is at hand (ADR 0123).
 */
export const planWindow = (now: number) => ({
  oldest: localDate(now, -(HISTORY_DAYS - 1)),
  newest: localDate(now, PLAN_DAYS - 1),
});
/** The rides a start reads: the last 13 days and today. */
export const historyWindow = (now: number) => ({
  oldest: localDate(now, -(HISTORY_DAYS - 1)),
  newest: localDate(now),
});

/**
 * How long what was read stays valid (ADR 0078). `events` are the planned workouts with the rides
 * done (the plan and its mirror), `library` the workouts and folders. Nothing reloads on a timer
 * or on focus: a stale resource is read when it is asked for (start, refresh, saved ride, library
 * shown), and shown from the cache meanwhile.
 */
export const VALIDITY_MS = {
  athlete: 60 * 60_000,
  events: 15 * 60_000,
  library: 24 * 60 * 60_000,
} as const;
export type Stamped = keyof typeof VALIDITY_MS;
/** `settings` is the athlete's settings alone (one request): the mailbox says they changed (ADR 0079). */
export type Resource = Stamped | 'settings';

/** The refresh button reads again at most once a minute. */
export const REFRESH_COOLDOWN_MS = 60_000;
/** The service answered 401 or 403: the token is no longer valid. */
export class TokenRejected extends Error {}

/** What is kept for a start without network. */
export interface Cache {
  /** When the latest resource was read. Old readers of the file need it. */
  readonly fetchedAt: number;
  /** When each resource was read; a cache from before has none, and every resource is stale. */
  readonly fetched?: Partial<Record<Stamped, number>>;
  readonly athlete: AthleteProfile;
  /** The field of the Ride settings the FTP was read from, which a change is written to. */
  readonly ftpField: 'indoor_ftp' | 'ftp';
  readonly workouts: PlannedWorkout[];
  /** The rides done in the last days (ADR 0076); none from before, or without the scope. */
  readonly history?: CompletedWorkout[];
  /** None when the token lacks the scope of the library, or before it was loaded. */
  readonly library?: LibraryWorkout[];
  /** The `workout_doc` of each library workout by its id, as intervals.icu has it. */
  readonly libraryDocs?: Record<string, unknown>;
  /** The entries planned from another library, by event id (sync.ts). */
  readonly links?: Record<string, Link>;
  /** The bound intervals.icu keeps for the last, open heart rate zone. */
  readonly heartRateTop?: number;
  /** The spans the large calendar asked for, with when each was read (ADR 0088); none from before. */
  readonly spans?: readonly ReadSpan[];
}

/** What the plugin holds between two requests. */
export interface Held {
  ftpField: Cache['ftpField'];
  libraryDocs: Record<string, unknown>;
  links: Record<string, Link>;
  heartRateTop?: number;
  /** What is shown, and kept: none before the first load. */
  cache?: Cache;
}

export interface Env extends AccountSession {
  readonly held: Held;
  readonly uncertain: Set<string>;
}

/** Whether a resource is there and still valid at `now`. */
export const isFresh = (cache: Cache | undefined, resource: Resource, now: number): boolean => {
  if (resource === 'settings') {
    return false;
  }
  const at = cache?.fetched?.[resource];
  return at !== undefined && now - at < VALIDITY_MS[resource] && now >= at;
};
