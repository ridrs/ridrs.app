// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ActivityState,
  type CompletedWorkout,
  type DraggedWorkout,
  type NextRide,
  type NextRideChange,
  type PlannedWorkout,
  plannedEntryKey,
} from '@ridrs/contracts';
import { matchDone } from './done.ts';
import { rodeNextRide } from './rode.ts';

/*
 * The next ride and the plan (ADR 0123): the plan puts the workout it wants now into the next
 * ride by itself and takes it out again once it is done. Pure: the owner of `ride.next` hands in
 * the rider's day, the chosen calendar and the rides done.
 */

/** What the plan is read from: the chosen calendar without binned entries, and the rides done. */
export interface PlanView {
  /** The rider's local date, `YYYY-MM-DD`. */
  readonly today: string;
  /** The provider of the calendar. */
  readonly provider: string;
  /** Its planned workouts, binned ones left out. */
  readonly workouts: readonly PlannedWorkout[];
  /** The rides done, of every provider, merged (`mergeCompleted`). */
  readonly rides: readonly CompletedWorkout[];
}

/** The workout the plan wants ridden now, and whether its day has passed. */
export interface PlannedNow {
  readonly workout: PlannedWorkout;
  readonly missed: boolean;
}

const keyOf = (view: PlanView, workout: PlannedWorkout) =>
  plannedEntryKey(view.provider, workout.id);

/**
 * The latest day up to today that has a planned workout: today, or the last planned day before
 * it. A missed workout can be caught up until the next planned day comes.
 */
function latestPlannedDay(view: PlanView): string | undefined {
  let latest: string | undefined;
  for (const workout of view.workouts) {
    if (workout.date <= view.today && (latest === undefined || workout.date > latest))
      latest = workout.date;
  }
  return latest;
}

/** The workouts of the latest planned day that no ride from that day to today did, in calendar order. */
function openOfLatestDay(view: PlanView): {
  readonly day?: string;
  readonly open: PlannedWorkout[];
} {
  const day = latestPlannedDay(view);
  if (day === undefined) return { open: [] };
  const plans = view.workouts
    .filter((workout) => workout.date === day)
    .map((workout) => ({
      workout,
      key: keyOf(view, workout),
      provider: view.provider,
      id: workout.id,
      title: workout.name,
      ...(workout.durationSeconds === undefined
        ? {}
        : { durationSeconds: workout.durationSeconds }),
      ...(workout.trainingLoad === undefined ? {} : { trainingLoad: workout.trainingLoad }),
    }));
  const rides = view.rides.filter((ride) => ride.date >= day && ride.date <= view.today);
  return { day, open: matchDone(plans, rides).open.map((plan) => plan.workout) };
}

/**
 * The workout the plan wants ridden now: of the latest planned day up to today, the first one no
 * ride did and that is not `declined`. None when that day's workouts are all done or declined: an
 * earlier day never comes back.
 */
export function plannedNow(
  view: PlanView,
  declined: readonly string[] = [],
): PlannedNow | undefined {
  const { day, open } = openOfLatestDay(view);
  const workout = open.find((each) => !declined.includes(keyOf(view, each)));
  return workout && day ? { workout, missed: day < view.today } : undefined;
}

/** Whether the latest planned day up to today is today and every workout of it was ridden. */
export function doneToday(view: PlanView): boolean {
  const { day, open } = openOfLatestDay(view);
  return day === view.today && open.length === 0;
}

/** The first planned workout after today, for the hint of an empty next ride. */
export function plannedLater(view: PlanView): PlannedWorkout | undefined {
  return view.workouts
    .filter((workout) => workout.date > view.today)
    .reduce<PlannedWorkout | undefined>(
      (first, each) => (first === undefined || each.date < first.date ? each : first),
      undefined,
    );
}

/** A planned workout as the next ride holds it. */
export const asDragged = (view: PlanView, workout: PlannedWorkout): DraggedWorkout => ({
  kind: 'planned',
  from: view.provider,
  id: workout.id,
  name: workout.name,
  date: workout.date,
});

const sameEntry = (a: DraggedWorkout | undefined, b: DraggedWorkout | undefined): boolean =>
  a !== undefined &&
  b !== undefined &&
  (a.kind === 'planned'
    ? b.kind === 'planned' && a.from === b.from && a.id === b.id
    : b.kind === 'library' && a.from === b.from && a.workoutId === b.workoutId);

/** The next ride with the optional fields that are empty left out, so `{}` is no next ride. */
function tidy(next: {
  workout?: DraggedWorkout | undefined;
  route?: NextRide['route'];
  workoutFrom?: NextRide['workoutFrom'];
  aside?: DraggedWorkout | undefined;
  declined?: readonly string[] | undefined;
}): NextRide {
  return {
    ...(next.workout ? { workout: next.workout } : {}),
    ...(next.route ? { route: next.route } : {}),
    ...(next.workout && next.workoutFrom === 'plan' ? { workoutFrom: 'plan' as const } : {}),
    ...(next.aside ? { aside: next.aside } : {}),
    ...(next.declined && next.declined.length > 0 ? { declined: [...next.declined] } : {}),
  };
}

const declinedWith = (next: NextRide, key: string | undefined): string[] => {
  const declined = next.declined ?? [];
  return key === undefined || declined.includes(key) ? [...declined] : [...declined, key];
};

const keyOfDragged = (workout: DraggedWorkout | undefined): string | undefined =>
  workout?.kind === 'planned' ? plannedEntryKey(workout.from, workout.id) : undefined;

/**
 * The next ride as the plan has it now. A workout of the plan that is no longer the one it wants
 * leaves (done, binned, moved, overtaken by a later planned day); an empty place takes the one it
 * wants. A workout of the rider is never touched. `aside` stays while it is still the plan's
 * workout; `declined` keeps only entries of the latest planned day on. Without a view (the
 * calendar not loaded yet) nothing changes.
 */
export function settleNextRide(next: NextRide, view: PlanView | undefined): NextRide {
  if (!view) return next;
  const fromPlan = next.workout !== undefined && next.workoutFrom === 'plan';
  const kept = (next.declined ?? []).filter((key) => {
    const day = latestPlannedDay(view);
    return view.workouts.some(
      (workout) => keyOf(view, workout) === key && (day === undefined || workout.date >= day),
    );
  });
  const wanted = plannedNow(view, kept);
  const wantedWorkout = wanted ? asDragged(view, wanted.workout) : undefined;
  let workout = next.workout;
  let workoutFrom = next.workoutFrom;
  if (fromPlan && !sameEntry(workout, wantedWorkout)) {
    workout = undefined;
    workoutFrom = undefined;
  }
  if (workout === undefined && wantedWorkout) {
    workout = wantedWorkout;
    workoutFrom = 'plan';
  }
  // While the rider's workout stands in, `aside` is today's plan as long as it is the one wanted.
  const aside =
    workoutFrom !== 'plan' && next.aside && sameEntry(next.aside, wantedWorkout) && !wanted?.missed
      ? next.aside
      : undefined;
  return tidy({ workout, route: next.route, workoutFrom, aside, declined: kept });
}

/**
 * The next ride after a change of the rider (ADR 0123, decisions N4 and N6):
 *
 * - a workout set over today's planned one puts that one `aside`; over a missed one, declines it;
 * - the rider's workout taken out brings `aside` back, else what the plan wants;
 * - a workout of the plan taken out is declined;
 * - Take planned workout puts the plan's workout of now in place of the rider's, a declined one too.
 */
export function changeNextRide(
  next: NextRide,
  change: NextRideChange,
  view: PlanView | undefined,
): NextRide {
  const fromPlan = next.workout !== undefined && next.workoutFrom === 'plan';
  switch (change.action) {
    case 'set': {
      if (!change.workout)
        return settleNextRide(tidy({ ...next, route: change.route ?? next.route }), view);
      const replaced = fromPlan ? next.workout : undefined;
      const missed =
        replaced?.kind === 'planned' && view !== undefined && replaced.date < view.today;
      return settleNextRide(
        tidy({
          ...next,
          workout: change.workout,
          workoutFrom: 'rider',
          route: change.route ?? next.route,
          aside: replaced && !missed ? replaced : next.aside,
          declined: missed ? declinedWith(next, keyOfDragged(replaced)) : next.declined,
        }),
        view,
      );
    }
    case 'remove': {
      if (change.part === 'route') return settleNextRide(tidy({ ...next, route: undefined }), view);
      if (fromPlan) {
        return settleNextRide(
          tidy({
            ...next,
            workout: undefined,
            workoutFrom: undefined,
            declined: declinedWith(next, keyOfDragged(next.workout)),
          }),
          view,
        );
      }
      const back = next.aside;
      return settleNextRide(
        tidy({ ...next, workout: back, workoutFrom: back ? 'plan' : undefined, aside: undefined }),
        view,
      );
    }
    case 'take-planned': {
      const offered = view ? offeredPlan(next, view) : undefined;
      if (!view || !offered) return next;
      const key = keyOf(view, offered.workout);
      return settleNextRide(
        tidy({
          ...next,
          workout: asDragged(view, offered.workout),
          workoutFrom: 'plan',
          aside: undefined,
          declined: (next.declined ?? []).filter((each) => each !== key),
        }),
        view,
      );
    }
  }
}

/**
 * The planned workout the next ride offers with Take planned workout: what the plan wants now
 * while the place holds the rider's workout or nothing, and else today's one the rider took out.
 * A missed workout the rider declined is not offered again (N6).
 */
export function offeredPlan(next: NextRide, view: PlanView): PlannedNow | undefined {
  if (next.workout !== undefined && next.workoutFrom === 'plan') return undefined;
  const wanted = plannedNow(view, next.declined) ?? plannedNow(view);
  if (!wanted || (wanted.missed && (next.declined ?? []).includes(keyOf(view, wanted.workout))))
    return undefined;
  return sameEntry(next.workout, asDragged(view, wanted.workout)) ? undefined : wanted;
}

/**
 * The next ride after a ride finished: a ride with every part it holds clears it (ADR 0096), and
 * a planned entry the ride rode is declined at once, before the rides done name it.
 */
export function nextRideAfterFinish(
  next: NextRide,
  finished: ActivityState,
  view: PlanView | undefined,
): NextRide {
  if (finished.state !== 'finished') return next;
  const ridden = finished.workout?.planned;
  const declined = declinedWith(
    next,
    ridden ? plannedEntryKey(ridden.provider, ridden.id) : undefined,
  );
  const after = rodeNextRide(next, finished) ? tidy({ declined }) : tidy({ ...next, declined });
  return settleNextRide(after, view);
}
