// SPDX-License-Identifier: AGPL-3.0-or-later

import { TRAINING_RANGE_MAX_DAYS } from '@ridrs/contracts';
import { isSpanFresh, spanDays } from '@ridrs/remote-provider';
import { followLibraries } from './calendar.ts';
import { loadResources } from './load.ts';
import { type Env, isFresh, REFRESH_COOLDOWN_MS, type Resource, VALIDITY_MS } from './model.ts';

export function workQueue(env: Env) {
  const { ctx, held } = env;
  let busy = false;
  /** What is asked for and not yet read: one piece of work reads all of it. */
  const pending = new Set<Resource>();
  /** The spans of days asked for and not yet read, by `oldest|newest`; read in the same piece of work. */
  const pendingSpans = new Map<string, { oldest: string; newest: string }>();
  /** The spans being read now: asked for again meanwhile, they are not read twice. */
  const readingSpans = new Set<string>();
  let lastRefreshAt: number | undefined;
  /** Runs one piece of asynchronous work at a time; requests during it are dropped. */
  const run = (work: () => Promise<void>) => {
    if (busy || ctx.signal.aborted) {
      return;
    }
    busy = true;
    work()
      .catch((error: unknown) => ctx.logger.error({ error }, 'intervals.icu: unexpected failure'))
      .finally(() => {
        busy = false;
        if (ctx.signal.aborted) return;
        if (pending.size > 0 || pendingSpans.size > 0) {
          drain();
        } else if (followWanted) {
          runFollow();
        }
      });
  };

  /**
   * A library workout changed: its future entries follow (structured-workouts.md, section 10).
   * After the work that runs, once, however often it was asked for meanwhile.
   */
  let followWanted = false;
  const runFollow = () =>
    run(async () => {
      followWanted = false;
      await followLibraries(env, ctx.clock.now());
    });
  const follow = () => {
    followWanted = true;
    if (!busy) {
      runFollow();
    }
  };

  /** Reads what was asked for while other work ran, once, together. */
  const drain = () =>
    run(async () => {
      const resources = [...pending];
      pending.clear();
      const spans = [...pendingSpans.entries()];
      pendingSpans.clear();
      for (const [key] of spans) {
        readingSpans.add(key);
      }
      try {
        await loadResources(
          env,
          resources,
          ctx.clock.now(),
          spans.map(([, span]) => span),
        );
      } finally {
        for (const [key] of spans) {
          readingSpans.delete(key);
        }
      }
    });

  /** Reads the stale ones of `resources`; a fresh one costs nothing. `force` reads them all. */
  const want = (resources: readonly Resource[], force = false) => {
    const now = ctx.clock.now();
    for (const resource of resources) {
      if (force || !isFresh(held.cache, resource, now)) {
        pending.add(resource);
      }
    }
    if (pending.size > 0) {
      drain();
    }
  };

  function refresh() {
    const now = ctx.clock.now();
    if (
      lastRefreshAt === undefined ||
      now - lastRefreshAt >= REFRESH_COOLDOWN_MS ||
      now < lastRefreshAt
    ) {
      lastRefreshAt = now;
      want(['athlete', 'events'], true);
    }
  }
  function range(oldest: string, newest: string) {
    if (spanDays(oldest, newest) > TRAINING_RANGE_MAX_DAYS) {
      throw new Error(
        `At most ${TRAINING_RANGE_MAX_DAYS} days are read at once, not ${oldest} to ${newest}`,
      );
    }
    const key = `${oldest}|${newest}`;
    const fresh = isSpanFresh(
      held.cache?.spans ?? [],
      oldest,
      newest,
      ctx.clock.now(),
      VALIDITY_MS.events,
    );
    if (!fresh && !readingSpans.has(key)) {
      pendingSpans.set(key, { oldest, newest });
      drain();
    }
  }
  return { run, follow, want, refresh, range };
}
