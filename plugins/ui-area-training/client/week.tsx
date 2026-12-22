// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type CompletedWorkout,
  type DataWriteResult,
  DEFAULT_PROVIDER,
  DRAG_REMOVABLE,
  DRAG_WORKOUT,
  type DraggedWorkout,
  dataSourceState,
  isEntryBinned,
  isRideBinned,
  type Removable,
  setDragged,
  trainingCalendarHandOverService,
  trainingCalendarMoveService,
  trainingCalendarPlanService,
  trainingCalendarState,
  trainingHistoryState,
  trainingLibrarySaveService,
  trainingLibraryState,
  trashItemState,
  type Workout,
  type WorkoutDetailsSubject,
} from '@ridrs/contracts';
import { IconButton, iconStyle, userDocument } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { sameRide } from '@ridrs/workout';
import { type DragEvent, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { INITIAL_TRAINING, TRAINING_DOCUMENT } from '../document.ts';
import {
  addDays,
  addEntry,
  addMonths,
  arrivedEntry,
  type Calendar,
  FIRST_WEEK,
  localToday,
  matchDone,
  mergeCompleted,
  monthDays,
  moveEntry,
  newWorkoutId,
  onlyIntoBin,
  type Pending,
  type PlannedItem,
  plannedWorkouts,
  type RideSource,
  rideRemovals,
  ridrsSessions,
  WEEKDAYS,
  type Weekday,
  weekDate,
  withPending,
} from './calendar.ts';
import { focusKeyProps, OpenDetails } from './details.tsx';
import { messages } from './i18n/index.ts';
import { useShownDays } from './shown-days.ts';
import { chartWorkout, useChartAthlete, WorkoutChartSlot } from './workout-chart.tsx';

/** From Lucide (ISC, see the folder's LICENSE), painted as masks in the text colour. */
const CHEVRON_LEFT = new URL('./assets/icons/chevron-left.svg', import.meta.url).href;
const CHEVRON_RIGHT = new URL('./assets/icons/chevron-right.svg', import.meta.url).href;
export const MAXIMIZE = new URL('./assets/icons/maximize-2.svg', import.meta.url).href;
const CHECK = new URL('./assets/icons/check.svg', import.meta.url).href;

/** What the rider changed in this area, kept at once (ADR 0059). */
export const useTraining = userDocument(TRAINING_DOCUMENT, INITIAL_TRAINING);

/** What is being dragged: an entry of the calendar, a ride done, or a workout of a library. */
export type Drag =
  | {
      readonly kind: 'entry';
      readonly id: string;
      /** A rest day, a note or an outdoor ride of a day that has passed keeps its day: only the bin takes it. */
      readonly onlyIntoBin?: boolean;
    }
  | {
      /** A ride done keeps its day: only the bin takes it, which deletes it from every provider that has it. */
      readonly kind: 'ride';
      readonly id: string;
      readonly name: string;
      readonly removals: readonly { readonly provider: string; readonly id: string }[];
    }
  | LibraryDrag;

/** A workout of a library on its way into the calendar; a template at a chosen length (ADR 0174). */
export interface LibraryDrag {
  readonly kind: 'library';
  readonly provider: string;
  readonly workoutId: string;
  readonly name: string;
  readonly durationSeconds?: number;
}

/** What the pointer shows: a workout of a catalog is copied into the calendar (a plus), an entry of it moved. */
export const effectOf = (drag: Drag): 'copy' | 'move' =>
  drag.kind === 'library' ? 'copy' : 'move';

/**
 * What a drag carries for the other plugins' views (ADR 0096): a workout for the next ride, and
 * what the bin of the menu takes.
 */
export interface Carried {
  readonly workout?: DraggedWorkout;
  readonly removable?: Removable;
}

export const startDrag =
  (drag: Drag, set: (drag: Drag | undefined) => void, carried: Carried = {}) =>
  (event: DragEvent<HTMLElement>) => {
    // Some web views start no drag without data.
    event.dataTransfer?.setData('text/plain', drag.kind === 'entry' ? drag.id : drag.name);
    if (carried.workout) setDragged(event.dataTransfer, DRAG_WORKOUT, carried.workout);
    if (carried.removable) setDragged(event.dataTransfer, DRAG_REMOVABLE, carried.removable);
    // A planned workout is moved in the calendar, and copied as the next ride's workout.
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed =
        drag.kind === 'entry' && carried.workout ? 'copyMove' : effectOf(drag);
    }
    set(drag);
  };

/**
 * What a planned entry becomes when it is dropped onto the rider's workouts: a copy of its
 * workout, with its steps, or why it cannot be one.
 */
export type Keeping =
  | { readonly name: string; readonly workout: Workout }
  | { readonly name: string; readonly why: string };

/** "45 min"; nothing for a ride of no length. */
const minutes = (seconds: number | undefined) =>
  seconds !== undefined && Math.round(seconds / 60) > 0
    ? `${Math.round(seconds / 60)} min`
    : undefined;

const detailOf = (ride: CompletedWorkout): string =>
  [
    minutes(ride.durationSeconds),
    ride.trainingLoad ? `${Math.round(ride.trainingLoad)} TSS` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

/**
 * The week the calendar shows, and what the rider can do with it: the entries of the chosen
 * calendar and the rides done by every provider (ADR 0076) on its days, a drag that plans or moves
 * a workout, and the answer of a calendar that refused one. The calendar of ridrs holds this week's
 * entries only (they have weekdays, no dates): other weeks show what the providers have.
 */
export function useWeek(ctx: UiContext) {
  const text = useMessages(ctx, messages);
  const [state, change] = useTraining(ctx);
  const today = localToday();
  const [offset, setOffset] = useState(0);
  const [monthOffset, setMonthOffset] = useState(0);
  const [drag, setDrag] = useState<Drag>();
  // A workout the details want planned (ADR 0174): the days that take it offer "Plan on …".
  const [placing, setPlacing] = useState<LibraryDrag>();
  const [refusal, setRefusal] = useState<string>();
  // Plans and moves a provider has not answered: shown at once, with a sign that they are not kept yet.
  const [pending, setPending] = useState<readonly Pending[]>([]);
  const nextKey = useRef(1);
  // What became of the last entry dropped onto the rider's workouts.
  const [kept, setKept] = useState<string>();
  // What is in the bin of the menu (ADR 0096) is hidden here until it is restored or deleted.
  const bin = useStateEntries(ctx, trashItemState);
  const monday = addDays(weekDate('Monday', today), offset * 7);
  const dateOf = (day: Weekday) => addDays(monday, WEEKDAYS.indexOf(day));

  // The calendar is a data source (ADR 0075): its owner learns of every change. Not of the
  // initial entries, which its owner has read from the same document.
  // Again when a library workout an entry was dropped from changes: Today follows an edit.
  const libraries = useStateEntries(ctx, trainingLibraryState);
  const handedOver = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (state.calendar.entries === FIRST_WEEK.entries && bin.size === 0) return;
    const shown = state.calendar.entries.filter(
      (entry) => !isEntryBinned(bin, DEFAULT_PROVIDER, entry.id),
    );
    const workouts = plannedWorkouts(shown, localToday(), libraries);
    const same = JSON.stringify(workouts);
    if (handedOver.current === same) return;
    handedOver.current = same;
    ctx
      .call(trainingCalendarHandOverService, { workouts })
      .catch((error: unknown) =>
        ctx.logger.warn(`Could not hand over the calendar: ${String(error)}`),
      );
  }, [ctx, state.calendar.entries, libraries, bin]);
  // An entry of ridrs that leaves the bin was deleted by this area's host side, or restored:
  // the document is read again, as only the host side changed it (ADR 0096).
  const ownBinned = [...bin.keys()]
    .filter((key) => key.startsWith(`calendar-entry:${DEFAULT_PROVIDER}:`))
    .join('\n');
  const lastOwnBinned = useRef(ownBinned);
  useEffect(() => {
    const left = lastOwnBinned.current
      .split('\n')
      .some((key) => key !== '' && !ownBinned.split('\n').includes(key));
    lastOwnBinned.current = ownBinned;
    if (left) {
      useTraining
        .reload(ctx)
        .catch((error: unknown) =>
          ctx.logger.warn(`Could not read the calendar again: ${String(error)}`),
        );
    }
  }, [ctx, ownBinned]);
  // Where nothing takes the dragged workout (the library, the menu), the drop is refused outright:
  // left to the web view, the pointer can show a plus as if the workout could be added there.
  useEffect(() => {
    if (drag === undefined) return;
    const refuse = (event: globalThis.DragEvent) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
    };
    const ignore = (event: globalThis.DragEvent) => {
      if (!event.defaultPrevented) event.preventDefault();
    };
    document.addEventListener('dragover', refuse);
    document.addEventListener('drop', ignore);
    return () => {
      document.removeEventListener('dragover', refuse);
      document.removeEventListener('drop', ignore);
    };
  }, [drag]);
  const calendar = (update: (calendar: Calendar) => Calendar) =>
    change((s) => ({ ...s, calendar: update(s.calendar) as typeof s.calendar }));

  const calendars = useStateEntries(ctx, trainingCalendarState);
  const chosen =
    useStateEntries(ctx, dataSourceState).get('training.calendar')?.provider ?? DEFAULT_PROVIDER;
  const ownEntriesOnly = chosen === DEFAULT_PROVIDER;
  const providerWorkouts = calendars.get(chosen)?.data?.workouts ?? [];
  // A change is shown until its entry is in the provider's calendar. The calendar arrives before the
  // answer to the write (and an answer can also come first), so the entry is neither gone nor
  // listed twice for a moment: the change is hidden at once when its entry is there.
  const shownPending = pending.filter((change) => !arrivedEntry(change, providerWorkouts));
  // The entry a plan became takes over the key of its pending entry for good: one entry, updated.
  const claims = useRef(new Map<string, string>());
  for (const change of pending) {
    const entry = change.moving === undefined ? arrivedEntry(change, providerWorkouts) : undefined;
    if (entry) claims.current.set(entry.id, `pending-${change.key}`);
  }
  useEffect(() => {
    if (shownPending.length !== pending.length) setPending(shownPending);
  }, [pending, shownPending]);
  /** The weekday a date has in this week; none for a date of another week. */
  const thisWeeksDay = (date: string): Weekday | undefined =>
    WEEKDAYS.find((day) => weekDate(day, today) === date);
  const planned = (date: string): readonly PlannedItem[] => {
    if (ownEntriesOnly) {
      const day = thisWeeksDay(date);
      return day === undefined
        ? []
        : state.calendar.entries
            .filter((entry) => entry.day === day && !isEntryBinned(bin, chosen, entry.id))
            .map((entry) => ({ ...entry, key: entry.id, provider: chosen }));
    }
    const entries = providerWorkouts
      .filter((workout) => workout.date === date && !isEntryBinned(bin, chosen, workout.id))
      .map((workout) => ({
        id: workout.id,
        provider: chosen,
        kind: 'workout' as const,
        title: workout.name,
        ...(minutes(workout.durationSeconds)
          ? { detail: minutes(workout.durationSeconds) as string }
          : {}),
        ...(workout.durationSeconds === undefined
          ? {}
          : { durationSeconds: workout.durationSeconds }),
        ...(workout.trainingLoad === undefined ? {} : { trainingLoad: workout.trainingLoad }),
        ...(chartWorkout(workout) ? { chart: chartWorkout(workout) as Workout } : {}),
      }));
    return withPending(entries, date, shownPending, claims.current);
  };

  const histories = useStateEntries(ctx, trainingHistoryState);
  const rideSources: RideSource[] = [...histories.values()].map((source) => ({
    provider: source.provider,
    writable: source.writable,
    rides: source.data?.workouts ?? [],
  }));
  /** What deleting a ride done takes, at every provider that has it; none when it cannot be deleted. */
  const sessions = ridrsSessions(rideSources);
  const removalsOf = (ride: CompletedWorkout) => rideRemovals(ride, rideSources, sessions);
  const completed = mergeCompleted(
    rideSources.map((source) => source.rides),
    sessions,
  ).filter(
    (ride) => !(removalsOf(ride) ?? []).some(({ provider, id }) => isRideBinned(bin, provider, id)),
  );
  /**
   * What a day lists: the plans not yet ridden, and the rides, each with the plan it did. A plan
   * that was ridden is listed once, as its ride.
   */
  const day = (date: string) =>
    matchDone(
      planned(date),
      completed.filter((ride) => ride.date === date),
    );

  /**
   * Only today and the days after it take a workout; the calendar of ridrs only this week's. A
   * ride done, and a rest day, a note or an outdoor ride of a day that has passed, keep their day.
   */
  const droppable = (date: string, carried: Drag | undefined = drag) =>
    carried?.kind !== 'ride' &&
    !(carried?.kind === 'entry' && carried.onlyIntoBin) &&
    date >= today &&
    (!ownEntriesOnly || thisWeeksDay(date) !== undefined);

  /** Waits for the provider's answer to a change that is shown meanwhile; a refusal takes it back. */
  const written = (change: Omit<Pending, 'key'>, answer: Promise<DataWriteResult>) => {
    const key = nextKey.current++;
    const label = calendars.get(chosen)?.label ?? chosen;
    const before = providerWorkouts
      .filter((workout) => workout.date === change.date)
      .map((workout) => workout.id);
    setPending((all) => [...all, { ...change, key, before }]);
    const settled = () => setPending((all) => all.filter((item) => item.key !== key));
    answer.then(
      (result) => {
        if (result.ok) {
          // Should its entry never come (a refresh that failed), the change does not stay shown for good.
          setTimeout(settled, 4000);
        } else {
          settled();
          setRefusal(text.planRefused(label, result.reason));
        }
      },
      (error: unknown) => {
        settled();
        ctx.logger.warn(`Could not change the calendar: ${String(error)}`);
        setRefusal(text.writeFailed(label));
      },
    );
  };
  const drop = (date: string, carried: Drag | undefined = drag) => {
    const drag = carried;
    if (drag === undefined || drag.kind === 'ride' || !droppable(date, drag)) return;
    const day = thisWeeksDay(date) ?? 'Monday';
    setRefusal(undefined);
    if (drag.kind === 'entry') {
      if (ownEntriesOnly) calendar((c) => moveEntry(c, drag.id, day));
      else {
        const title =
          (calendars.get(chosen)?.data?.workouts ?? []).find((workout) => workout.id === drag.id)
            ?.name ?? '';
        written(
          { date, title, moving: drag.id },
          ctx.call(trainingCalendarMoveService, { key: chosen, id: drag.id, date }),
        );
      }
    } else if (ownEntriesOnly) {
      // The calendar of ridrs is this area's own: the workout becomes one of its entries.
      calendar((c) =>
        addEntry(c, {
          day,
          kind: 'workout',
          title: drag.name,
          library: {
            from: drag.provider,
            workoutId: drag.workoutId,
            ...(drag.durationSeconds === undefined
              ? {}
              : { durationSeconds: drag.durationSeconds }),
          },
        }),
      );
    } else {
      written(
        { date, title: drag.name },
        ctx.call(trainingCalendarPlanService, {
          key: chosen,
          date,
          workoutId: drag.workoutId,
          from: drag.provider,
          ...(drag.durationSeconds === undefined ? {} : { durationSeconds: drag.durationSeconds }),
        }),
      );
    }
  };

  /**
   * What the entry `id` becomes as one of the rider's workouts (the library of ridrs): a copy of
   * the workout with its steps, under an id of its own. Rest days, notes and outdoor rides have no
   * steps, nor has a planned workout its calendar keeps without them; a workout planned from the
   * library of ridrs is there already.
   */
  const keepable = (id: string): Keeping => {
    const own = ownEntriesOnly
      ? state.calendar.entries.find((entry) => entry.id === id)
      : undefined;
    const planned = ownEntriesOnly
      ? undefined
      : providerWorkouts.find((workout) => workout.id === id);
    if (own && own.kind !== 'workout') return { name: own.title, why: text.kindNoSteps[own.kind] };
    const link = own?.library ?? planned?.library;
    const linked = link
      ? libraries.get(link.from)?.data?.workouts.find((workout) => workout.id === link.workoutId)
      : undefined;
    const name = linked?.name ?? planned?.name ?? own?.title ?? '';
    if (link?.from === DEFAULT_PROVIDER && linked) return { name, why: text.alreadyKept(name) };
    // The workout the library has where the entry links one, else the entry's own steps.
    const source = linked ?? planned;
    const workout = source ? chartWorkout(source) : undefined;
    if (!source || !workout) return { name, why: text.noSteps(name) };
    const taken = new Set(
      (libraries.get(DEFAULT_PROVIDER)?.data?.workouts ?? []).map((each) => each.id),
    );
    return {
      name,
      workout: {
        ...workout,
        id: newWorkoutId(workout.name, taken),
        ...(workout.description === undefined && source.description
          ? { description: source.description }
          : {}),
      },
    };
  };

  /** Adds the dragged entry's workout to the library of ridrs, and says how that went. */
  const keep = () => {
    if (drag?.kind !== 'entry') return;
    const keeping = keepable(drag.id);
    if (!('workout' in keeping)) return;
    setKept(undefined);
    ctx.call(trainingLibrarySaveService, { key: DEFAULT_PROVIDER, workout: keeping.workout }).then(
      (result) => setKept(result.ok ? text.kept(keeping.name) : text.keepRefused(keeping.name)),
      (error: unknown) => {
        ctx.logger.warn(`Could not add to the workouts: ${String(error)}`);
        setKept(text.keepFailed(keeping.name));
      },
    );
  };

  /** The details an entry of the calendar opens: a workout the provider has, not one still being saved or the area's samples. */
  const detailsOf = (entry: PlannedItem): WorkoutDetailsSubject | undefined =>
    entry.kind !== 'workout' ||
    entry.pending ||
    (ownEntriesOnly && FIRST_WEEK.entries.some((sample) => sample.id === entry.id))
      ? undefined
      : { kind: 'planned', from: chosen, id: entry.id };

  return {
    today,
    monday,
    monthOffset,
    setMonthOffset,
    localId(ride: CompletedWorkout) {
      const local = histories.get(DEFAULT_PROVIDER)?.data?.workouts ?? [];
      return (
        local.find((item) => item.externalId && item.externalId === ride.externalId)?.id ??
        local.find((item) => sameRide(item, ride, sessions))?.id
      );
    },
    detailsOf,
    offset,
    setOffset,
    dateOf,
    day,
    droppable,
    drop,
    placing,
    setPlacing,
    /** Plans the workout that waits for a day on `date`, and asks for none any more. */
    place: (date: string) => {
      if (!placing) return;
      drop(date, placing);
      setPlacing(undefined);
    },
    removalsOf,
    keepable,
    keep,
    kept,
    drag,
    setDrag,
    refusal,
    ownEntriesOnly,
    favourites: state.favourites,
    change,
    calendar,
  };
}

export type Week = ReturnType<typeof useWeek>;

export const WEEK_CSS = `
.tw { display: flex; flex-direction: column; gap: 14px; }
.tw-bar { display: flex; align-items: center; gap: 10px; }
.tw-bar-range { flex: 1; font-size: 22px; letter-spacing: .02em; }
.tw-bar-range small { margin-left: 10px; color: var(--ridrs-text-muted); font-size: var(--ridrs-size-label); }
.tw-grid { position: relative; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr));
  overflow: hidden; border-radius: var(--ridrs-radius-lg); box-shadow: var(--ridrs-edge);
  background: var(--ridrs-card-quiet); }
.tw-day { position: relative; display: flex; flex-direction: column; gap: 8px; min-width: 0;
  min-height: var(--tw-day-height, 230px); padding: 0 8px 12px;
  border-left: 1px solid var(--ridrs-line); transition: background .15s; }
.tw-day:first-child { border-left: 0; }
.tw-day-head { display: flex; align-items: baseline; gap: 8px; padding: 12px 4px 8px;
  border-bottom: 1px solid var(--ridrs-line); }
.tw-day-name { font-size: var(--ridrs-size-label); letter-spacing: .12em; color: var(--ridrs-text-muted); }
.tw-date-name { margin-left: auto; font-size: 30px; line-height: 1; font-weight: 500; color: var(--ridrs-text); }
.tw-day[data-today] { background: linear-gradient(180deg, rgb(204 255 0 / .1), transparent 55%); }
.tw-day[data-today]::before { content: ""; position: absolute; inset: 0 0 auto; height: 3px;
  background: var(--ridrs-accent); }
.tw-day[data-today] .tw-day-name, .tw-day[data-today] .tw-date-name { color: var(--ridrs-accent); }
.tw-day[data-past] .tw-date-name { color: var(--ridrs-text-muted); }
.tw-day[data-over] { background: rgb(204 255 0 / .08); box-shadow: inset 0 0 0 2px var(--ridrs-accent); }
.tw-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.tw-entry { transition: background var(--ridrs-ease), box-shadow var(--ridrs-ease); position: relative; display: flex; flex-direction: column; gap: 2px;
  padding: 8px 10px 8px 14px; overflow: hidden; border-radius: var(--ridrs-radius-sm);
  background: var(--ridrs-surface-raised); box-shadow: var(--ridrs-edge); }
.tw-entry-name { overflow-wrap: anywhere; font-size: 14px; line-height: 1.15; }
.tw-entry-open { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; border-radius: 2px; }
.tw-entry-label { font-size: var(--ridrs-size-label); letter-spacing: .06em; color: var(--ridrs-text-muted); }
/* Every entry is a small card of the same shape; its kind is the bar at its left edge: planned cyan,
   done volt, outdoor green, rest and note grey. A done entry also shows a check in volt. */
.tw-entry::before { content: ""; position: absolute; inset: 0 auto 0 0; width: 4px; background: var(--ridrs-info); }
.tw-entry[draggable="true"] { cursor: grab; }
:root[data-input-mode="pointer"]:not([data-cursor-hidden]) .tw-entry[data-state="planned"][draggable="true"]:hover { background: var(--ridrs-card-quiet); }
.tw-entry[data-kind="rest"]::before, .tw-entry[data-kind="note"]::before { background: var(--ridrs-text-muted); }
.tw-entry[data-kind="outdoor"]::before { background: var(--ridrs-ok); }
.tw-ride { display: grid; gap: var(--ridrs-space-1); width: 100%; }
.tw-ride .tw-more { margin-left:auto; flex:none; }
.tw-ride::after { content: ""; position: absolute; inset: 0; }
.tw-entry[data-state="done"]:hover { background: var(--ridrs-surface-raised); }
.tw-entry[data-state="done"]:hover .tw-entry-name { text-decoration: underline; }
.tw-entry[data-state="done"]::before { background: var(--ridrs-accent); }
.tw-entry[data-state="done"] .tw-entry-name { display: flex; align-items: center; gap: 6px; }
.tw-entry[data-state="done"] .pv-glyph { width: 14px; height: 14px; color: var(--ridrs-accent); }
/* Not kept yet: a light sweeps across the entry until the provider has it. */
.tw-entry[data-pending] { overflow: hidden; }
.tw-entry[data-pending]::after { content: ""; position: absolute; inset: 0; transform: translateX(-100%);
  background: linear-gradient(100deg, transparent 30%, rgb(0 240 255 / .35) 50%, transparent 70%);
  animation: tw-sweep 1.1s ease-in-out infinite; }
@keyframes tw-sweep { to { transform: translateX(100%); } }
@media (prefers-reduced-motion: reduce) { .tw-entry[data-pending]::after { animation: none; transform: none; opacity: .4; } }
.tw-note { margin: 0; color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small); }
/* The way back to today's week or month: a link beside what is shown. */
.tw-current { margin-left: 10px; padding: 2px 4px; border: 0; border-radius: var(--ridrs-radius-sm); background: none;
  color: var(--ridrs-info); font: inherit; font-size: var(--ridrs-size-label); letter-spacing: .02em; text-transform: inherit;
  text-decoration: underline; text-underline-offset: 3px; cursor: pointer; vertical-align: middle; }
/* While a workout of the details waits for a day (ADR 0174): the question, and "Plan here" in each day that takes it. */
.tw-placing { display: flex; align-items: center; gap: var(--ridrs-space-2); }
.tw-plan-day { width: 100%; margin: 4px 0; padding: 6px 8px; border: 1px dashed var(--ridrs-accent); border-radius: var(--ridrs-radius);
  background: none; color: var(--ridrs-text); font: inherit; font-size: var(--ridrs-size-small); cursor: pointer; }
.tw-plan-day:hover { background: var(--ridrs-accent); color: var(--ridrs-accent-text); }
/* The box of the rider's workouts' tiles: where a planned workout is dropped to become one of the workouts. */
.tr-workouts-drop { position: relative; min-height: 96px; border-radius: var(--ridrs-radius-lg); transition: box-shadow var(--ridrs-ease); }
.tr-workouts-drop[data-dragging] { box-shadow: 0 0 0 2px rgb(204 255 0 / .5); }
.tr-workouts-drop[data-dragging][data-refused] { box-shadow: 0 0 0 2px var(--ridrs-line); }
.tr-workouts-drop[data-over] { box-shadow: 0 0 0 3px var(--ridrs-accent); }
/* While a planned workout is dragged, the box says over its tiles whether it takes it. */
.tr-workouts-drop-hint { position: absolute; inset: 0; z-index: 40; display: flex; align-items: flex-start;
  justify-content: center; margin: 0; padding: 24px 20px; border-radius: var(--ridrs-radius-lg);
  background: var(--ridrs-surface); color: var(--ridrs-text); font-size: 15px; letter-spacing: .02em;
  text-align: center; backdrop-filter: blur(4px); pointer-events: none; }
.tr-workouts-drop[data-over] .tr-workouts-drop-hint { background: var(--ridrs-surface-raised); }
.tr-workouts-drop-hint[data-refused] { color: var(--ridrs-text-muted); }
/* The month: whole weeks, each day a cell with its number and what it lists. */
.tm .tw-bar-range { font-size: 30px; }
.tm-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); overflow: hidden;
  border-radius: var(--ridrs-radius-lg); box-shadow: var(--ridrs-edge); background: var(--ridrs-card-quiet); }
.tm-weekday { padding: 10px 10px 8px; font-size: var(--ridrs-size-label); letter-spacing: .12em; color: var(--ridrs-text-muted);
  border-bottom: 1px solid var(--ridrs-line); }
.tm-day { position: relative; display: flex; flex-direction: column; gap: 6px; min-width: 0; min-height: 118px;
  padding: 8px; border-top: 1px solid var(--ridrs-line); border-left: 1px solid var(--ridrs-line);
  transition: background .15s; }
.tm-day:nth-child(7n + 1) { border-left: 0; }
.tm-day:nth-child(-n + 14) { border-top: 0; }
.tm-date { align-self: flex-end; font-size: 18px; line-height: 1; font-weight: 500; color: var(--ridrs-text); }
.tm-day[data-past] .tm-date { color: var(--ridrs-text-muted); }
.tm-day[data-outside] { background: rgb(0 0 0 / .25); }
.tm-day[data-outside] .tm-date { opacity: .45; }
.tm-day[data-today] { background: linear-gradient(180deg, rgb(204 255 0 / .1), transparent 70%); }
.tm-day[data-today]::before { content: ""; position: absolute; inset: 0 0 auto; height: 3px;
  background: var(--ridrs-accent); }
.tm-day[data-today] .tm-date { color: var(--ridrs-accent); }
.tm-day[data-over] { background: rgb(204 255 0 / .08); box-shadow: inset 0 0 0 2px var(--ridrs-accent); }
.tm-day .tw-list { gap: 4px; }
.tm-day .tw-entry { padding: 4px 6px 4px 10px; }
.tm-day .tw-entry-name { font-size: var(--ridrs-size-label); }
.tm-day .tw-entry-label { font-size: var(--ridrs-size-label); }
[data-breakpoint="compact"] .tm-day { min-height: 72px; padding: 4px; }
[data-breakpoint="compact"] .tm-day .tw-entry-label { display: none; }
[data-breakpoint="compact"] .tw-grid { grid-template-columns: minmax(0, 1fr); }
[data-breakpoint="compact"] .tw-day { display: grid; grid-template-columns: 7rem minmax(0, 1fr); gap: 4px 12px;
  min-height: 0; border-left: 0; border-top: 1px solid var(--ridrs-line); padding: 8px 12px; }
[data-breakpoint="compact"] .tw-day:first-child { border-top: 0; }
[data-breakpoint="compact"] .tw-day-head { border-bottom: 0; padding: 4px 0; flex-direction: column; gap: 0; }
[data-breakpoint="compact"] .tw-date-name { margin-left: 0; font-size: 24px; }
`;

/** A local date (`YYYY-MM-DD`) as a `Date` at local midnight, for formatting. */
const at = (date: string) => {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/**
 * A day of the calendar: a drop target with what it lists, the plans not yet ridden and the
 * rides, a plan that was ridden once, as its ride ("as planned").
 */
function Day({
  ctx,
  week,
  date,
  className,
  head,
  attributes,
}: {
  readonly ctx: UiContext;
  readonly week: Week;
  readonly date: string;
  readonly className: string;
  readonly head: ReactNode;
  readonly attributes?: Readonly<Record<string, string | boolean | undefined>>;
}) {
  const text = useMessages(ctx, messages);
  const [over, setOver] = useState(false);
  const { today, drag, setDrag } = week;
  const past = date < today;
  const { open, done } = week.day(date);
  const endDrag = () => setDrag(undefined);
  const athlete = useChartAthlete(ctx);
  const openDetails = useContext(OpenDetails);
  return (
    <div
      className={className}
      data-date={date}
      data-today={date === today || undefined}
      data-past={past || undefined}
      data-over={(over && drag !== undefined) || undefined}
      {...attributes}
      onDragOver={(event) => {
        if (drag === undefined || !week.droppable(date)) return;
        event.preventDefault();
        // Over a day too: the pointer goes by where the workout comes from, not by where it is.
        if (event.dataTransfer) event.dataTransfer.dropEffect = effectOf(drag);
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        week.drop(date);
        setDrag(undefined);
      }}
    >
      {head}
      {week.placing && week.droppable(date, week.placing) ? (
        <button
          type="button"
          className="tw-plan-day"
          data-plan-day=""
          aria-label={text.planOn(text.weekdays[weekdayOf(date)])}
          onClick={() => week.place(date)}
        >
          {text.planHere}
        </button>
      ) : null}
      <ul className="tw-list">
        {open.map((entry) => {
          const subject = week.detailsOf(entry);
          const label = entry.kind === 'workout' ? entry.title : text.kinds[entry.kind];
          return (
            <li
              key={entry.key}
              className="tw-entry tr-entry"
              data-state="planned"
              data-kind={entry.kind}
              data-pending={entry.pending || undefined}
              draggable={!entry.pending}
              onDragStart={startDrag(
                {
                  kind: 'entry',
                  id: entry.id,
                  ...(onlyIntoBin(entry.kind, past) ? { onlyIntoBin: true } : {}),
                },
                setDrag,
                {
                  ...(entry.kind === 'workout'
                    ? {
                        workout: {
                          kind: 'planned',
                          from: entry.provider ?? DEFAULT_PROVIDER,
                          id: entry.id,
                          name: label,
                          date,
                        },
                      }
                    : {}),
                  removable: {
                    kind: 'calendar-entry',
                    provider: entry.provider ?? DEFAULT_PROVIDER,
                    id: entry.id,
                    title: label,
                    date,
                  },
                },
              )}
              onDragEnd={endDrag}
            >
              {subject ? (
                <button
                  type="button"
                  className="tw-entry-name tw-entry-open"
                  {...focusKeyProps(`entry:${entry.id}`)}
                  onClick={() => openDetails({ subject, focusKey: `entry:${entry.id}` })}
                >
                  {label}
                </button>
              ) : (
                <span className="tw-entry-name">{label}</span>
              )}
              {entry.chart ? (
                <WorkoutChartSlot
                  ctx={ctx}
                  workout={entry.chart}
                  athlete={athlete}
                  variant="micro"
                />
              ) : null}
              {entry.pending ? (
                <span className="tw-entry-label">{text.saving}</span>
              ) : entry.detail ? (
                <span className="tw-entry-label">{entry.detail}</span>
              ) : null}
            </li>
          );
        })}
        {done.map(({ ride, plan }) => {
          const removals = week.removalsOf(ride);
          const id = week.localId(ride);
          const focusKey = `ride:${id ?? ride.id}`;
          return (
            <li
              key={ride.id}
              className="tw-entry"
              data-state="done"
              data-done
              data-as-planned={plan ? true : undefined}
              title={plan ? text.ridAsPlanned(plan.title) : undefined}
              draggable={removals !== undefined}
              onDragStart={
                removals
                  ? startDrag({ kind: 'ride', id: ride.id, name: ride.name, removals }, setDrag, {
                      removable: {
                        kind: 'done-ride',
                        removals: [...removals],
                        title: ride.name,
                        date: ride.date,
                      },
                    })
                  : undefined
              }
              onDragEnd={removals ? endDrag : undefined}
            >
              <button
                type="button"
                className="tw-entry-open tw-ride"
                aria-label={text.analyse(ride.name)}
                {...focusKeyProps(focusKey)}
                onClick={() => openDetails({ subject: { kind: 'ride', ride, id }, focusKey })}
              >
                <span className="tw-entry-name">
                  <span className="pv-glyph" aria-hidden="true" style={iconStyle(CHECK)} />
                  {ride.name}
                  <span
                    className="pv-glyph tw-more"
                    aria-hidden="true"
                    style={iconStyle(CHEVRON_RIGHT)}
                  />
                </span>
                {plan || detailOf(ride) ? (
                  <span className="tw-entry-label">
                    {[plan ? text.asPlanned : undefined, detailOf(ride) || undefined]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * The bar above a calendar: back and forth, what is shown, and the way back to today's week or
 * month. "This week" names the week that is today's; on another one it is the link back to it.
 */
function Bar({
  ctx,
  title,
  current,
  currentLabel,
  previous,
  next,
  onPrevious,
  onNext,
  onCurrent,
  children,
}: {
  readonly ctx: UiContext;
  readonly title: string;
  readonly current: boolean;
  readonly currentLabel: string;
  readonly previous: string;
  readonly next: string;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  readonly onCurrent: () => void;
  readonly children?: ReactNode;
}) {
  useMessages(ctx, messages);
  return (
    <div className="tw-bar">
      <IconButton label={previous} icon={CHEVRON_LEFT} onClick={onPrevious} />
      <IconButton label={next} icon={CHEVRON_RIGHT} onClick={onNext} />
      <h2 className="tw-bar-range tw-title" style={{ margin: 0 }}>
        {title}
        {current ? (
          <small>{currentLabel}</small>
        ) : (
          <button type="button" className="tw-current" onClick={onCurrent}>
            {currentLabel}
          </button>
        )}
      </h2>
      {children}
    </div>
  );
}

/** The weekday of a date, `YYYY-MM-DD`. */
const weekdayOf = (date: string): Weekday => WEEKDAYS[(at(date).getDay() + 6) % 7] as Weekday;

/**
 * The question for a day while a workout of the details waits for one (ADR 0174): the focus goes
 * to the first day that takes it; Cancel, like Back, plans nothing.
 */
function Placing({ ctx, week }: { readonly ctx: UiContext; readonly week: Week }) {
  const text = useMessages(ctx, messages);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    place.current?.closest('.tw')?.querySelector<HTMLElement>('[data-plan-day]')?.focus();
  }, []);
  const { placing } = week;
  if (!placing) return null;
  return (
    <div ref={place} className="tw-note tw-placing" role="status" data-testid="week-placing">
      <span>
        {text.chooseDay(placing.name)}
        {placing.durationSeconds === undefined
          ? ''
          : ` · ${Math.round(placing.durationSeconds / 60)} min`}
      </span>
      <button type="button" className="tw-current" onClick={() => week.setPlacing(undefined)}>
        {text.cancel}
      </button>
    </div>
  );
}

/** The week as seven days from left to right: plans and rides together in each day. */
export function WeekCalendar({
  ctx,
  week,
  onOpenLarge,
}: {
  readonly ctx: UiContext;
  readonly week: Week;
  /** Offers the large calendar on its own page. */
  readonly onOpenLarge: () => void;
}) {
  const text = useMessages(ctx, messages);
  const { offset, setOffset } = week;
  const short = new Intl.DateTimeFormat(text.dateLocale, { day: 'numeric', month: 'short' });
  const sunday = week.dateOf('Sunday');
  return (
    <div className="tw" data-week-start={week.monday}>
      <Bar
        ctx={ctx}
        title={`${short.format(at(week.monday))} – ${short.format(at(sunday))}`}
        current={offset === 0}
        currentLabel={text.thisWeek}
        previous={text.previousWeek}
        next={text.nextWeek}
        onPrevious={() => setOffset(offset - 1)}
        onNext={() => setOffset(offset + 1)}
        onCurrent={() => setOffset(0)}
      >
        <IconButton label={text.openLarge} icon={MAXIMIZE} onClick={onOpenLarge} />
      </Bar>
      {week.refusal ? (
        <p className="tw-note" role="status">
          {week.refusal}
        </p>
      ) : null}
      {week.ownEntriesOnly && offset !== 0 ? <p className="tw-note">{text.thisWeekOnly}</p> : null}
      {week.placing ? <Placing ctx={ctx} week={week} /> : null}
      <div className="tw-grid">
        {WEEKDAYS.map((day) => {
          const date = week.dateOf(day);
          return (
            <Day
              key={day}
              ctx={ctx}
              week={week}
              date={date}
              className="tw-day"
              attributes={{ 'data-calendar-day': day }}
              head={
                <div className="tw-day-head">
                  <span className="tw-day-name" title={text.weekdays[day]}>
                    {text.short(text.weekdays[day])}
                  </span>
                  <span className="tw-date-name">{at(date).getDate()}</span>
                </div>
              }
            />
          );
        })}
      </div>
    </div>
  );
}

/** The month as whole weeks, Monday first: the large calendar, paged by month. */
export function MonthCalendar({ ctx, week }: { readonly ctx: UiContext; readonly week: Week }) {
  const text = useMessages(ctx, messages);
  const { monthOffset: offset, setMonthOffset: setOffset } = week;
  const month = addMonths(week.today.slice(0, 7), offset);
  const days = monthDays(month);
  // The providers read the weeks of the month shown when it is paged to (ADR 0088).
  useShownDays(ctx, days[0], days.at(-1));
  const title = new Intl.DateTimeFormat(text.dateLocale, { month: 'long', year: 'numeric' }).format(
    at(`${month}-01`),
  );
  return (
    <div className="tw tm" data-month={month}>
      <Bar
        ctx={ctx}
        title={title}
        current={offset === 0}
        currentLabel={text.thisMonth}
        previous={text.previousMonth}
        next={text.nextMonth}
        onPrevious={() => setOffset(offset - 1)}
        onNext={() => setOffset(offset + 1)}
        onCurrent={() => setOffset(0)}
      />
      {week.refusal ? (
        <p className="tw-note" role="status">
          {week.refusal}
        </p>
      ) : null}
      {week.ownEntriesOnly ? <p className="tw-note">{text.thisWeekOnly}</p> : null}
      <div className="tm-grid">
        {WEEKDAYS.map((day) => (
          <span key={day} className="tm-weekday" title={text.weekdays[day]}>
            {text.short(text.weekdays[day])}
          </span>
        ))}
        {days.map((date) => (
          <Day
            key={date}
            ctx={ctx}
            week={week}
            date={date}
            className="tm-day"
            attributes={{
              'data-calendar-date': date,
              'data-outside': !date.startsWith(month) || undefined,
            }}
            head={<span className="tm-date">{at(date).getDate()}</span>}
          />
        ))}
      </div>
    </div>
  );
}
