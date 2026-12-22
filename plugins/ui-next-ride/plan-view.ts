// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type CompletedWorkout,
  type DataSource,
  type DataSourceChoice,
  DEFAULT_PROVIDER,
  type TrainingCalendar,
  type TrashItem,
  withoutBinned,
} from '@ridrs/contracts';
import { mergeCompleted, type PlanView, ridrsSessions } from '@ridrs/workout';
import { localDate } from './day.ts';

/** The app state the plan of the next ride is read from, as the host and the tile have it. */
export interface PlanSources {
  readonly now: number;
  readonly choices: ReadonlyMap<string, DataSourceChoice | undefined>;
  readonly calendars: ReadonlyMap<string, DataSource<TrainingCalendar>>;
  readonly histories: ReadonlyMap<
    string,
    DataSource<{ readonly workouts: readonly CompletedWorkout[] }>
  >;
  readonly bin: ReadonlyMap<string, TrashItem | undefined>;
}

/**
 * The calendar the next ride reads (ADR 0075): the rider's choice, else ridrs on this device; where
 * that provider offers no calendar at all, the first one there is, so a connected service is used
 * before a source was chosen.
 */
export function calendarProvider(
  choices: PlanSources['choices'],
  calendars: PlanSources['calendars'],
): string {
  const wanted = choices.get('training.calendar')?.provider ?? DEFAULT_PROVIDER;
  if (calendars.has(wanted)) return wanted;
  return [...calendars.keys()][0] ?? wanted;
}

/**
 * The plan as the next ride reads it (ADR 0123): the chosen calendar without binned entries, and
 * the rides done of every provider merged. None while the calendar has no data yet.
 */
export function planView(sources: PlanSources): PlanView | undefined {
  const provider = calendarProvider(sources.choices, sources.calendars);
  const calendar = withoutBinned(sources.calendars, sources.bin).get(provider)?.data;
  if (!calendar) return undefined;
  const lists = [...sources.histories].map(([source, history]) => ({
    provider: source,
    writable: false,
    rides: history.data?.workouts ?? [],
  }));
  return {
    today: localDate(sources.now),
    provider,
    workouts: calendar.workouts,
    rides: mergeCompleted(
      lists.map((list) => list.rides),
      ridrsSessions(lists),
    ),
  };
}
