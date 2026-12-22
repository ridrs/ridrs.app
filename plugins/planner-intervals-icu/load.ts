// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type CompletedWorkout,
  type PlannedWorkout,
  type TrainingAccount,
  trainingAccountState,
} from '@ridrs/contracts';
import {
  holds,
  localDate,
  mergeDays,
  type Purpose,
  RateLimited,
  type ReadSpan,
  withSpan,
} from '@ridrs/remote-provider';
import { rateLimited, rejectToken } from './account-status.ts';
import { keep, readCache, setSources } from './cache.ts';
import { linkedWorkouts } from './calendar.ts';
import {
  ftpField,
  heartRateTop,
  libraryDocs,
  toActivities,
  toAthlete,
  toLibrary,
} from './intervals.ts';
import {
  type Cache,
  type Env,
  historyWindow,
  LABEL,
  planWindow,
  type Resource,
  SERVICE,
  SITE,
  type Stamped,
  TOKEN_KEY,
  TokenRejected,
} from './model.ts';

/**
 * At start: the cache is shown at once, and what in it is stale is read in the background. Without
 * a cache, the athlete and the plan are read. A fresh cache costs no request.
 */
export async function startUp(
  env: Env,
  want: (resources: readonly Resource[]) => void,
): Promise<void> {
  const { ctx, secrets, files, held } = env;
  let token: string | undefined;
  try {
    token = await secrets.get(TOKEN_KEY);
  } catch (error) {
    ctx.logger.warn({ error }, 'intervals.icu: the secret store could not be read');
  }
  if (!token) {
    ctx.state.set(trainingAccountState, SERVICE, {
      service: SERVICE,
      label: LABEL,
      state: 'disconnected',
    });
    setSources(ctx, 'unavailable');
    return;
  }
  const cached = await readCache(files);
  if (cached) {
    held.cache = cached;
    held.ftpField = cached.ftpField;
    held.libraryDocs = cached.libraryDocs ?? {};
    held.links = cached.links ?? {};
    if (cached.heartRateTop !== undefined) {
      held.heartRateTop = cached.heartRateTop;
    }
    ctx.state.set(trainingAccountState, SERVICE, {
      service: SERVICE,
      label: LABEL,
      state: 'connected',
      ...(cached.athlete.name ? { athleteName: cached.athlete.name } : {}),
    });
    setSources(ctx, 'ready', cached);
  }
  // Called after this work: `run` is busy until it ends, so what is wanted is read right after.
  want(['athlete', 'events']);
}
/**
 * Reads `resources` with the stored token and keeps each as soon as it is read. Without a token
 * the rider is disconnected. Offline, what is held stands in, marked `offline`; rate limited, the
 * same, and the account says so.
 */
export async function loadResources(
  env: Env,
  resources: readonly Resource[],
  now: number,
  spans: readonly { readonly oldest: string; readonly newest: string }[] = [],
): Promise<void> {
  const { ctx, gateway, secrets, files, held } = env;
  const account = (state: TrainingAccount['state'], extra: Partial<TrainingAccount> = {}) =>
    ctx.state.set(trainingAccountState, SERVICE, {
      service: SERVICE,
      label: LABEL,
      state,
      ...extra,
    });

  let token: string | undefined;
  try {
    token = await secrets.get(TOKEN_KEY);
  } catch (error) {
    ctx.logger.warn({ error }, 'intervals.icu: the secret store could not be read');
  }
  if (!token) {
    return;
  }

  const request = (purpose: Purpose, path: string) =>
    gateway.request(purpose, {
      method: 'GET',
      url: `${SITE}${path}`,
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    });
  const get = async (purpose: Purpose, path: string): Promise<unknown> => {
    const response = await request(purpose, path);
    if (response.status === 401 || response.status === 403) {
      throw new TokenRejected();
    }
    if (response.status !== 200) {
      throw new Error(`intervals.icu answered ${response.status} for ${path}`);
    }
    return JSON.parse(response.body);
  };
  /** Today's wellness weight; none on a day without a record or with a token without the scope. */
  const wellnessWeight = async (): Promise<number | undefined> => {
    const response = await request('athlete', `/api/v1/athlete/0/wellness/${localDate(now)}`);
    if (response.status === 401) {
      throw new TokenRejected();
    }
    if (response.status === 404 || response.status === 403) {
      return undefined;
    }
    if (response.status !== 200) {
      throw new Error(`intervals.icu answered ${response.status} for the wellness record`);
    }
    const weight = (JSON.parse(response.body) as { weight?: unknown }).weight;
    return typeof weight === 'number' ? weight : undefined;
  };

  /** The library and its folders; none where the token lacks the scope. */
  const libraryBodiesOf = async (): Promise<[unknown, unknown] | undefined> => {
    const workouts = await request('library', '/api/v1/athlete/0/workouts');
    const folders = await request('library', '/api/v1/athlete/0/folders');
    if (workouts.status === 401 || folders.status === 401) {
      throw new TokenRejected();
    }
    if (workouts.status === 403 || folders.status === 403) {
      return undefined;
    }
    if (workouts.status !== 200 || folders.status !== 200) {
      throw new Error('intervals.icu did not answer with the library');
    }
    return [JSON.parse(workouts.body), JSON.parse(folders.body)];
  };

  /** The rides of the days `span`, the last days by default; none where the token lacks the scope. */
  const historyOf = async (
    span: { readonly oldest: string; readonly newest: string } = historyWindow(now),
  ): Promise<CompletedWorkout[] | undefined> => {
    const query = new URLSearchParams({ oldest: span.oldest, newest: span.newest });
    const response = await request('history', `/api/v1/athlete/0/activities?${query}`);
    if (response.status === 401) {
      throw new TokenRejected();
    }
    if (response.status === 403) {
      return undefined;
    }
    if (response.status !== 200) {
      throw new Error(`intervals.icu answered ${response.status} for the activities`);
    }
    return toActivities(JSON.parse(response.body));
  };

  try {
    const wanted = new Set(resources);
    // Without anything held, the athlete and the plan come first: they are what everything shows.
    if (!held.cache) {
      wanted.add('athlete');
      wanted.add('events');
    }
    let next: Cache = held.cache ?? {
      fetchedAt: now,
      athlete: {},
      ftpField: 'ftp',
      workouts: [],
    };
    const stamp = (resource: Stamped): Cache['fetched'] => ({ ...next.fetched, [resource]: now });

    if (wanted.has('settings') && !wanted.has('athlete') && held.cache) {
      // Only the settings changed: the weight stays as it was read, one request.
      const athleteBody = await get('athlete', '/api/v1/athlete/0');
      const athlete = toAthlete(athleteBody, held.cache.athlete.weight);
      held.ftpField = ftpField(athleteBody);
      held.heartRateTop = heartRateTop(athleteBody);
      next = { ...next, athlete, ftpField: held.ftpField };
      await keep(env, next);
    }
    if (wanted.has('athlete')) {
      const athleteBody = await get('athlete', '/api/v1/athlete/0');
      const weight = await wellnessWeight();
      const athlete = toAthlete(athleteBody, weight);
      held.ftpField = ftpField(athleteBody);
      held.heartRateTop = heartRateTop(athleteBody);
      next = {
        ...next,
        fetchedAt: now,
        fetched: stamp('athlete'),
        athlete,
        ftpField: held.ftpField,
      };
      account('connected', { athleteName: athlete.name });
      await keep(env, next);
    }
    /** The planned workouts of the days `span`. */
    /** `full` is the read of the whole plan, which also drops the links of entries gone (sync.ts). */
    const eventsOf = async (
      span: { readonly oldest: string; readonly newest: string },
      full: boolean,
    ) => {
      const query = new URLSearchParams({
        oldest: span.oldest,
        newest: span.newest,
        category: 'WORKOUT',
      });
      return linkedWorkouts(env, await get('events', `/api/v1/athlete/0/events?${query}`), full);
    };
    /**
     * `next` with the days of `plans` and `rides` replaced by what was read. The rest stays where
     * the default window or a span held holds it (ADR 0088).
     */
    const merged = (
      plans: { readonly oldest: string; readonly newest: string },
      workouts: PlannedWorkout[],
      rides: { readonly oldest: string; readonly newest: string },
      history: CompletedWorkout[] | undefined,
      held: readonly ReadSpan[],
    ): Pick<Cache, 'workouts' | 'history' | 'spans'> => ({
      workouts: mergeDays(next.workouts, plans, workouts, holds(planWindow(now), held)),
      ...(history
        ? {
            history: mergeDays(next.history ?? [], rides, history, holds(historyWindow(now), held)),
          }
        : {}),
      ...(held.length > 0 ? { spans: held } : {}),
    });
    if (wanted.has('events')) {
      const workouts = await eventsOf(planWindow(now), true);
      const history = await historyOf();
      next = {
        ...next,
        fetchedAt: now,
        fetched: stamp('events'),
        ...merged(planWindow(now), workouts, historyWindow(now), history, next.spans ?? []),
      };
      account('connected', { athleteName: next.athlete.name });
      await keep(env, next);
    }
    for (const span of spans) {
      const workouts = await eventsOf(span, false);
      const history = await historyOf(span);
      const kept = withSpan(next.spans ?? [], { ...span, at: now });
      next = { ...next, fetchedAt: now, ...merged(span, workouts, span, history, kept) };
      account('connected', { athleteName: next.athlete.name });
      await keep(env, next);
    }
    if (wanted.has('library')) {
      const bodies = await libraryBodiesOf();
      held.libraryDocs = bodies ? libraryDocs(bodies[0]) : {};
      const { library: _old, libraryDocs: _docs, ...rest } = next;
      // The library read takes a while: a change of the calendar written meanwhile is in the held plan, not in `next`.
      const plan = held.cache ? { workouts: held.cache.workouts } : {};
      next = {
        ...rest,
        ...plan,
        fetchedAt: now,
        fetched: stamp('library'),
        ...(bodies
          ? { library: toLibrary(bodies[0], bodies[1]), libraryDocs: held.libraryDocs }
          : {}),
      };
      await keep(env, next);
    }
  } catch (error) {
    if (ctx.signal.aborted) return;
    if (error instanceof TokenRejected) {
      await rejectToken(env);
      held.cache = undefined;
      setSources(ctx, 'unavailable');
      return;
    }
    if (error instanceof RateLimited) {
      ctx.logger.warn(
        { retryAfterMs: error.retryAfterMs },
        'intervals.icu: rate limited, nothing more is sent for now',
      );
      rateLimited(env);
      if (!held.cache) {
        setSources(ctx, 'unavailable');
      }
      return;
    }
    ctx.logger.warn({ error }, 'intervals.icu: the plan could not be loaded');
    const cached = held.cache ?? (await readCache(files));
    if (cached) {
      held.cache = cached;
      held.ftpField = cached.ftpField;
      held.libraryDocs = cached.libraryDocs ?? {};
      held.links = cached.links ?? {};
      account('connected', { athleteName: cached.athlete.name });
      setSources(ctx, 'offline', cached);
    } else {
      account('failed', { reason: 'unreachable' });
      setSources(ctx, 'unavailable');
    }
  }
}
