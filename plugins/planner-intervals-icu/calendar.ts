// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type DataWriteResult,
  type LibraryWorkout,
  type PlannedWorkout,
  trainingLibraryState,
} from '@ridrs/contracts';
import { holds, localDate } from '@ridrs/remote-provider';
import { lengthWithin, libraryEntryAtLength } from '@ridrs/workout';
import { isRecord, keep } from './cache.ts';
import { toWorkouts } from './intervals.ts';
import { loadResources } from './load.ts';
import { type Env, PLAN_DAYS, planWindow, SERVICE } from './model.ts';
import { contentSync, eventContent, eventHash, type Link, sourceHash, workoutOf } from './sync.ts';
import { send } from './write.ts';

/** A change of the calendar: a library workout on a day, a workout moved, a workout removed. */
type CalendarChange =
  | {
      readonly plan: {
        readonly date: string;
        readonly workoutId: string;
        readonly from: string;
        readonly durationSeconds?: number;
      };
    }
  | { readonly move: { readonly id: string; readonly date: string } }
  | { readonly remove: { readonly id: string } };

/**
 * Writes a change of the calendar to the events of intervals.icu (`POST`, `PUT`, `DELETE`). A
 * planned library workout is created with its steps. The calendar shown follows an accepted change
 * at once: it holds the planned rides of the next 14 days, as a load does. A move to the day the
 * workout is on sends nothing (ADR 0078).
 */
export async function writeCalendar(env: Env, change: CalendarChange): Promise<DataWriteResult> {
  const { ctx, held } = env;
  const now = ctx.clock.now();
  const loaded = held.cache;
  let workouts = loaded?.workouts ?? [];
  if ('plan' in change) {
    const { date, workoutId, from, durationSeconds } = change.plan;
    const found = ctx.state
      .entries(trainingLibraryState)
      .get(from)
      ?.data?.workouts.find((candidate) => candidate.id === workoutId);
    // A template at the length chosen (ADR 0174); one it does not offer plans its usual length.
    const length = lengthWithin(found?.template, durationSeconds);
    const workout = found ? libraryEntryAtLength(found, length) : undefined;
    // A workout of the library of intervals.icu goes with its document as intervals.icu has it:
    // nothing is rewritten.
    const doc = from === SERVICE ? held.libraryDocs[workoutId] : undefined;
    if (!workout || (from === SERVICE && doc === undefined)) {
      throw new Error(`The library of "${SERVICE}" has no workout "${workoutId}" of "${from}"`);
    }
    // A workout of another library goes with its whole content (structured-workouts.md, section 10).
    const mode = contentSync.send;
    const content =
      from === SERVICE
        ? {
            type: workout.sport === 'virtual-ride' ? 'VirtualRide' : 'Ride',
            name: workout.name,
            ...(workout.description !== undefined ? { description: workout.description } : {}),
            ...(workout.durationSeconds !== undefined
              ? { moving_time: workout.durationSeconds }
              : {}),
            workout_doc: doc,
          }
        : eventContent(workout, mode, (diagnostics) => logExport(env, workoutId, diagnostics));
    const sent = await send(env, 'calendar-write', 'POST', '/api/v1/athlete/0/events', {
      category: 'WORKOUT',
      start_date_local: `${date}T00:00:00`,
      ...content,
    });
    if (!sent.ok) {
      return sent;
    }
    const created = isRecord(sent.body) ? sent.body : undefined;
    if (from !== SERVICE && created?.id !== undefined) {
      held.links = {
        ...held.links,
        [String(created.id)]: {
          from,
          workoutId,
          ...(length === undefined ? {} : { durationSeconds: length }),
          date,
          mode,
          content: eventHash(created, mode),
          source: sourceHash(workout),
        },
      };
    }
    workouts = [...workouts, ...linkedWorkouts(env, [sent.body], false)];
  } else if ('move' in change) {
    const { id, date } = change.move;
    if (workouts.find((workout) => workout.id === id)?.date === date) {
      return { ok: true };
    }
    const sent = await send(
      env,
      'calendar-write',
      'PUT',
      `/api/v1/athlete/0/events/${encodeURIComponent(id)}`,
      {
        start_date_local: `${date}T00:00:00`,
      },
    );
    if (!sent.ok) {
      return sent;
    }
    workouts = workouts.map((workout) => (workout.id === id ? { ...workout, date } : workout));
    const link = held.links[id];
    if (link) {
      held.links = { ...held.links, [id]: { ...link, date } };
    }
  } else {
    const { id } = change.remove;
    const sent = await send(
      env,
      'calendar-write',
      'DELETE',
      `/api/v1/athlete/0/events/${encodeURIComponent(id)}`,
    );
    if (!sent.ok) {
      return sent;
    }
    workouts = workouts.filter((workout) => workout.id !== id);
    const { [id]: _gone, ...links } = held.links;
    held.links = links;
  }
  if (loaded) {
    // The days held: the next two weeks and the months the rider paged to (ADR 0088).
    const kept = holds(planWindow(now), loaded.spans ?? []);
    await keep(env, {
      ...loaded,
      workouts: workouts
        .filter((workout) => kept(workout.date))
        .sort((a, b) => a.date.localeCompare(b.date)),
    });
  }
  return { ok: true };
}

/**
 * Deletes a ride done (`DELETE /api/v1/activity/{id}`). The rides shown follow an accepted
 * deletion at once; a refused one leaves them as they are.
 */
export async function removeActivity(env: Env, id: string): Promise<DataWriteResult> {
  const sent = await send(
    env,
    'history-write',
    'DELETE',
    `/api/v1/activity/${encodeURIComponent(id)}`,
  );
  if (!sent.ok) {
    return sent;
  }
  const loaded = env.held.cache;
  if (loaded?.history) {
    await keep(env, { ...loaded, history: loaded.history.filter((ride) => ride.id !== id) });
  }
  return { ok: true };
}
/** The library workout of a link, a template at the length it was planned at (ADR 0174). */
function linkedEntry(
  libraries: ReadonlyMap<
    string,
    { readonly data?: { readonly workouts: readonly LibraryWorkout[] } }
  >,
  link: Link,
): LibraryWorkout | undefined {
  const entry = libraries
    .get(link.from)
    ?.data?.workouts.find((candidate) => candidate.id === link.workoutId);
  return entry ? libraryEntryAtLength(entry, link.durationSeconds) : undefined;
}

/** Notes of the exporter: what intervals.icu cannot hold of a workout, for the log. */
function logExport(
  env: Env,
  workoutId: string,
  diagnostics: readonly { code: string; message: string }[],
): void {
  if (diagnostics.length > 0) {
    env.ctx.logger.info(
      { workoutId, diagnostics },
      'intervals.icu: the workout was sent as near as it goes',
    );
  }
}

/**
 * The planned workouts of an answer of `…/events`, with the links of ridrs checked (sync.ts). An
 * entry intervals.icu still has as ridrs wrote it keeps its link and shows the steps of its
 * library workout; one that changed there keeps what intervals.icu has and loses its link, so
 * that ridrs never overwrites it. `full` is a read of the whole plan: then the links of entries
 * that are gone (removed in intervals.icu, or past) go as well.
 */
export function linkedWorkouts(env: Env, body: unknown, full: boolean): PlannedWorkout[] {
  const { ctx, held } = env;
  const events = new Map(
    (Array.isArray(body) ? body.filter(isRecord) : []).map(
      (event) => [String(event.id), event] as const,
    ),
  );
  const libraries = ctx.state.entries(trainingLibraryState);
  const links = { ...held.links };
  const workouts = toWorkouts(body).map((workout): PlannedWorkout => {
    const link = links[workout.id];
    if (!link) {
      return workout;
    }
    if (eventHash(events.get(workout.id), link.mode) !== link.content) {
      delete links[workout.id];
      ctx.logger.info(
        { id: workout.id },
        'intervals.icu: the entry was changed there and no longer follows its library workout',
      );
      return workout;
    }
    links[workout.id] = { ...link, date: workout.date };
    const entry = linkedEntry(libraries, link);
    // The library's own steps, as long as they are what was sent; intervals.icu's reading of them otherwise.
    const steps =
      entry && sourceHash(entry) === link.source ? workoutOf(entry).steps : workout.steps;
    return {
      ...workout,
      steps: [...steps],
      library: {
        from: link.from,
        workoutId: link.workoutId,
        ...(link.durationSeconds === undefined ? {} : { durationSeconds: link.durationSeconds }),
      },
    };
  });
  if (full) {
    const first = localDate(ctx.clock.now());
    const last = localDate(ctx.clock.now(), PLAN_DAYS - 1);
    for (const [id, link] of Object.entries(links)) {
      if (link.date < first || (link.date <= last && !events.has(id))) {
        delete links[id];
      }
    }
  }
  held.links = links;
  return workouts;
}

/**
 * Brings the future entries of changed library workouts up to date (structured-workouts.md,
 * section 10; A6): by `PUT` with the new content, without a question. Ridden and past entries stay.
 * The plan is read once first (two requests, ADR 0078), so that an entry changed in intervals.icu
 * since the last read loses its link instead of being overwritten. Nothing is sent when no linked
 * library workout changed. A refused write leaves the entry as it was; the next change or start
 * tries again.
 */
export async function followLibraries(env: Env, now: number): Promise<void> {
  const { ctx, held } = env;
  if (!held.cache) {
    return;
  }
  const today = localDate(now);
  const libraries = ctx.state.entries(trainingLibraryState);
  const entryOf = (link: Link) => linkedEntry(libraries, link);
  const due = () =>
    Object.entries(held.links).filter(([, link]) => {
      const entry = entryOf(link);
      return link.date >= today && entry !== undefined && sourceHash(entry) !== link.source;
    });
  if (due().length === 0) {
    return;
  }
  await loadResources(env, ['events'], now);
  const ridden = new Set((held.cache?.history ?? []).map((ride) => ride.date));
  for (const [id, link] of due()) {
    const entry = entryOf(link);
    if (!entry || (link.date === today && ridden.has(today))) {
      continue;
    }
    const sent = await send(
      env,
      'calendar-write',
      'PUT',
      `/api/v1/athlete/0/events/${encodeURIComponent(id)}`,
      eventContent(entry, link.mode, (diagnostics) => logExport(env, link.workoutId, diagnostics)),
    );
    if (!sent.ok) {
      continue;
    }
    held.links = {
      ...held.links,
      [id]: { ...link, content: eventHash(sent.body, link.mode), source: sourceHash(entry) },
    };
    const [updated] = linkedWorkouts(env, [sent.body], false);
    const cache = held.cache;
    if (updated && cache) {
      await keep(env, {
        ...cache,
        workouts: cache.workouts.map((workout) => (workout.id === id ? updated : workout)),
      });
    }
  }
}
