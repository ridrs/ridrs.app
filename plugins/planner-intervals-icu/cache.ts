// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AppFiles,
  athleteProfileSchema,
  athleteProfileState,
  completedWorkoutSchema,
  type DataSourceStatus,
  dataLibrarySourcesState,
  LIBRARY_SOURCES_KEY,
  libraryWorkoutSchema,
  trainingCalendarSchema,
  trainingCalendarState,
  trainingHistoryState,
  trainingLibraryState,
} from '@ridrs/contracts';
import type { AccountContext, ReadSpan } from '@ridrs/remote-provider';
import { CACHE_FILE, type Cache, type Env, LABEL, SERVICE } from './model.ts';
import type { Link } from './sync.ts';

/** The sources as last set, to offer the library again once the rider includes it (ADR 0150). */
export const lastSources = new WeakMap<AccountContext, Parameters<typeof setSources>>();

/** Whether the rider left the library of intervals.icu out (ADR 0150). */
export const libraryExcluded = (ctx: AccountContext): boolean =>
  ctx.state.get(dataLibrarySourcesState, LIBRARY_SOURCES_KEY)?.excluded.includes(SERVICE) ?? false;

/** Shows what an accepted change made of the data, and keeps it for a start without network. */
export async function keep(
  env: Env,
  kept: Cache,
  status: DataSourceStatus = 'ready',
): Promise<void> {
  const { links, heartRateTop: top } = env.held;
  const loaded: Cache = { ...kept, links, ...(top !== undefined ? { heartRateTop: top } : {}) };
  env.held.cache = loaded;
  setSources(env.ctx, status, loaded);
  await env.files
    .write(CACHE_FILE, new TextEncoder().encode(JSON.stringify(loaded)))
    .catch((error: unknown) => env.ctx.logger.warn({ error }, 'intervals.icu: plan not cached'));
}

/**
 * Both data types of this provider, with the data when there is any. `unavailable` has none: a
 * disconnected or rejected account is not served from the cache. The library is `loading` until
 * the first time it was asked for, and `unavailable` where the token lacks its scope.
 */
export function setSources(
  ctx: AccountContext,
  status: DataSourceStatus,
  loaded?: Cache,
  writable = status === 'ready' || status === 'offline',
): void {
  lastSources.set(ctx, [ctx, status, loaded, writable]);
  const common = {
    provider: SERVICE,
    label: LABEL,
    status,
    writable,
    // Behind an external API: a page collects changes in a draft (ADR 0078).
    remote: true,
    ...(loaded ? { fetchedAt: loaded.fetchedAt } : {}),
  };
  ctx.state.set(athleteProfileState, SERVICE, {
    ...common,
    ...(loaded ? { data: loaded.athlete } : {}),
  });
  ctx.state.set(trainingCalendarState, SERVICE, {
    ...common,
    ...(loaded ? { data: { workouts: loaded.workouts } } : {}),
  });
  // The rides done (ADR 0076): a ride is deleted, never changed.
  ctx.state.set(
    trainingHistoryState,
    SERVICE,
    loaded && !loaded.history
      ? { provider: SERVICE, label: LABEL, status: 'unavailable', writable: false, remote: true }
      : { ...common, ...(loaded?.history ? { data: { workouts: loaded.history } } : {}) },
  );
  // The library is read only.
  const library = loaded?.library;
  const asked = loaded?.fetched?.library !== undefined;
  const librarySource =
    loaded && !library && asked
      ? {
          provider: SERVICE,
          label: LABEL,
          status: 'unavailable' as const,
          writable: false,
          remote: true,
        }
      : loaded && !library
        ? {
            provider: SERVICE,
            label: LABEL,
            status: 'loading' as const,
            writable: false,
            remote: true,
          }
        : { ...common, writable: false, ...(library ? { data: { workouts: library } } : {}) };
  if (libraryExcluded(ctx)) {
    if (ctx.state.entries(trainingLibraryState).has(SERVICE)) {
      ctx.state.remove(trainingLibraryState, SERVICE);
    }
  } else {
    ctx.state.set(trainingLibraryState, SERVICE, librarySource);
  }
}
/**
 * The last load, if it can be read. A cache from before the data sources (ADR 0075) has the same
 * fields, plus a plan state and an athlete name that may be empty; one from before the budget
 * (ADR 0078) has no `fetched`, and every resource is stale.
 */
export async function readCache(files: AppFiles): Promise<Cache | undefined> {
  try {
    const bytes = await files.read(CACHE_FILE);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      fetchedAt?: unknown;
      fetched?: unknown;
      ftpField?: unknown;
      athlete?: { name?: unknown };
      workouts?: unknown;
      history?: unknown;
      library?: unknown;
      libraryDocs?: unknown;
      links?: unknown;
      heartRateTop?: unknown;
      spans?: unknown;
    };
    const { name, ...rest } = parsed.athlete ?? {};
    const athlete = athleteProfileSchema.safeParse({ ...rest, ...(name ? { name } : {}) });
    const calendar = trainingCalendarSchema.safeParse({ workouts: parsed.workouts });
    const history = completedWorkoutSchema.array().safeParse(parsed.history);
    const library = trainingCalendarSchema
      .extend({ workouts: libraryWorkoutSchema.array() })
      .safeParse({ workouts: parsed.library });
    const fetched = Object.fromEntries(
      (['athlete', 'events', 'library'] as const).flatMap((resource) => {
        const at = isRecord(parsed.fetched) ? parsed.fetched[resource] : undefined;
        return typeof at === 'number' ? [[resource, at] as const] : [];
      }),
    );
    return athlete.success && calendar.success && typeof parsed.fetchedAt === 'number'
      ? {
          fetchedAt: parsed.fetchedAt,
          ...(Object.keys(fetched).length > 0 ? { fetched } : {}),
          athlete: athlete.data,
          ftpField: parsed.ftpField === 'indoor_ftp' ? 'indoor_ftp' : 'ftp',
          workouts: calendar.data.workouts,
          ...(history.success ? { history: history.data } : {}),
          ...(library.success ? { library: library.data.workouts } : {}),
          ...(isRecord(parsed.libraryDocs) ? { libraryDocs: parsed.libraryDocs } : {}),
          links: linksOf(parsed.links),
          ...(typeof parsed.heartRateTop === 'number' ? { heartRateTop: parsed.heartRateTop } : {}),
          ...(spansOf(parsed.spans).length > 0 ? { spans: spansOf(parsed.spans) } : {}),
        }
      : undefined;
  } catch {
    return undefined;
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The links of a cache file; a link that is not whole is left out. */
function linksOf(value: unknown): Record<string, Link> {
  if (!isRecord(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([id, link]): Array<[string, Link]> => {
      if (!isRecord(link)) {
        return [];
      }
      const { from, workoutId, durationSeconds, date, mode, content, source } = link;
      return typeof from === 'string' &&
        typeof workoutId === 'string' &&
        (durationSeconds === undefined ||
          (Number.isInteger(durationSeconds) && (durationSeconds as number) > 0)) &&
        typeof date === 'string' &&
        (mode === 'description' || mode === 'workout_doc') &&
        typeof content === 'string' &&
        typeof source === 'string'
        ? [
            [
              id,
              {
                from,
                workoutId,
                ...(durationSeconds === undefined
                  ? {}
                  : { durationSeconds: durationSeconds as number }),
                date,
                mode,
                content,
                source,
              },
            ],
          ]
        : [];
    }),
  );
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The spans of a cache file that are well formed; none from before (ADR 0088). */
const spansOf = (value: unknown): ReadSpan[] =>
  Array.isArray(value)
    ? value.flatMap((span: unknown) =>
        isRecord(span) &&
        typeof span.oldest === 'string' &&
        DATE.test(span.oldest) &&
        typeof span.newest === 'string' &&
        DATE.test(span.newest) &&
        typeof span.at === 'number'
          ? [{ oldest: span.oldest, newest: span.newest, at: span.at }]
          : [],
      )
    : [];
