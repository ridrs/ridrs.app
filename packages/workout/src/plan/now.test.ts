// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ActivityState, CompletedWorkout, NextRide, PlannedWorkout } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import {
  changeNextRide,
  doneToday,
  nextRideAfterFinish,
  offeredPlan,
  type PlanView,
  plannedLater,
  plannedNow,
  settleNextRide,
} from './now.ts';

const plan = (id: string, date: string, name = id, minutes = 60): PlannedWorkout => ({
  id,
  date,
  name,
  sport: 'ride',
  durationSeconds: minutes * 60,
  trainingLoad: 70,
  steps: [],
});

const ride = (id: string, date: string, name: string, planned?: string): CompletedWorkout => ({
  id,
  date,
  name,
  sport: 'virtual-ride',
  ...(planned ? { planned: { provider: 'intervals.icu', id: planned } } : {}),
});

const view = (
  today: string,
  workouts: PlannedWorkout[],
  rides: CompletedWorkout[] = [],
): PlanView => ({
  today,
  provider: 'intervals.icu',
  workouts,
  rides,
});

const planned = (workout: PlannedWorkout) => ({
  kind: 'planned' as const,
  from: 'intervals.icu',
  id: workout.id,
  name: workout.name,
  date: workout.date,
});

const own = {
  kind: 'library' as const,
  from: 'ridrs',
  workoutId: 'gentle-waves',
  name: 'Gentle Waves',
};
const route = {
  offer: 'fixture/short-loop',
  world: { landscape: 'fixture', route: 'short-loop' },
  title: 'Short loop',
} as unknown as NonNullable<NextRide['route']>;

const monday = plan('mon', '2026-11-02', 'Threshold 3×10');
const tuesday = plan('tue', '2026-11-03', 'Tempo');
const wednesday = plan('wed', '2026-11-04', 'VO2 Max 5×4');
const wednesdayTwo = plan('wed2', '2026-11-04', 'Recovery 30', 30);
const thursday = plan('thu', '2026-11-05', 'Sweet Spot');

describe('the workout the plan wants now', () => {
  it("is today's first workout no ride did", () => {
    expect(plannedNow(view('2026-11-04', [wednesday, wednesdayTwo]))?.workout.id).toBe('wed');
    expect(
      plannedNow(
        view('2026-11-04', [wednesday, wednesdayTwo], [ride('r', '2026-11-04', 'x', 'wed')]),
      )?.workout.id,
    ).toBe('wed2');
  });

  it('is a missed one until the next planned day comes', () => {
    expect(plannedNow(view('2026-11-03', [monday, thursday]))).toEqual({
      workout: monday,
      missed: true,
    });
    expect(plannedNow(view('2026-11-04', [monday, thursday]))?.workout.id).toBe('mon');
    expect(plannedNow(view('2026-11-05', [monday, thursday]))?.workout.id).toBe('thu');
  });

  it('is caught up by a ride of a later day, and an earlier day never comes back', () => {
    expect(
      plannedNow(view('2026-11-03', [monday], [ride('r', '2026-11-03', 'Threshold 3x10')])),
    ).toBeUndefined();
    expect(
      plannedNow(view('2026-11-04', [monday, tuesday], [ride('r', '2026-11-04', 'Tempo')])),
    ).toBeUndefined();
  });

  it('is none for a workout planned only ahead, and skips declined entries', () => {
    expect(plannedNow(view('2026-11-04', [thursday]))).toBeUndefined();
    expect(
      plannedNow(view('2026-11-04', [wednesday, wednesdayTwo]), ['intervals.icu:wed'])?.workout.id,
    ).toBe('wed2');
  });

  it('tells a day done and the next planned one', () => {
    expect(
      doneToday(view('2026-11-04', [wednesday], [ride('r', '2026-11-04', 'VO2 Max 5x4')])),
    ).toBe(true);
    expect(doneToday(view('2026-11-04', [wednesday]))).toBe(false);
    expect(plannedLater(view('2026-11-04', [thursday, wednesday]))?.id).toBe('thu');
  });
});

describe('the next ride with the plan', () => {
  const today = view('2026-11-04', [wednesday, thursday]);

  it('fills an empty workout place and keeps the route', () => {
    expect(settleNextRide({ route }, today)).toEqual({
      route,
      workout: planned(wednesday),
      workoutFrom: 'plan',
    });
  });

  it('changes nothing while the calendar is not loaded', () => {
    expect(settleNextRide({ route }, undefined)).toEqual({ route });
  });

  it("never replaces the rider's workout", () => {
    expect(settleNextRide({ workout: own }, today)).toEqual({ workout: own });
  });

  it('lets a done workout of the plan go, and the next one of the day follows', () => {
    const next: NextRide = { workout: planned(wednesday), workoutFrom: 'plan' };
    const done = view(
      '2026-11-04',
      [wednesday, wednesdayTwo],
      [ride('r', '2026-11-04', 'VO2 Max 5x4')],
    );
    expect(settleNextRide(next, done)).toEqual({
      workout: planned(wednesdayTwo),
      workoutFrom: 'plan',
    });
    expect(
      settleNextRide(
        next,
        view('2026-11-04', [wednesday], [ride('r', '2026-11-04', 'VO2 Max 5x4')]),
      ),
    ).toEqual({});
  });

  it('lets a missed workout go when the next planned day comes', () => {
    const next: NextRide = { workout: planned(monday), workoutFrom: 'plan', route };
    expect(settleNextRide(next, view('2026-11-05', [monday, thursday]))).toEqual({
      workout: planned(thursday),
      workoutFrom: 'plan',
      route,
    });
  });

  it("puts today's planned workout aside under the rider's, and brings it back (N4)", () => {
    const filled = settleNextRide({}, today);
    const mine = changeNextRide(filled, { action: 'set', workout: own }, today);
    expect(mine).toEqual({ workout: own, aside: planned(wednesday) });
    expect(changeNextRide(mine, { action: 'remove', part: 'workout' }, today)).toEqual({
      workout: planned(wednesday),
      workoutFrom: 'plan',
    });
  });

  it("brings today's plan when the rider's workout leaves, also without aside", () => {
    expect(changeNextRide({ workout: own }, { action: 'remove', part: 'workout' }, today)).toEqual({
      workout: planned(wednesday),
      workoutFrom: 'plan',
    });
  });

  it('keeps a planned workout the rider took out out for its day, and offers it', () => {
    const filled = settleNextRide({}, today);
    const out = changeNextRide(filled, { action: 'remove', part: 'workout' }, today);
    expect(out).toEqual({ declined: ['intervals.icu:wed'] });
    expect(settleNextRide(out, today)).toEqual(out);
    expect(offeredPlan(out, today)?.workout.id).toBe('wed');
    expect(changeNextRide(out, { action: 'take-planned' }, today)).toEqual({
      workout: planned(wednesday),
      workoutFrom: 'plan',
    });
    // The next planned day fills the place again.
    expect(settleNextRide(out, view('2026-11-05', [wednesday, thursday]))).toEqual({
      workout: planned(thursday),
      workoutFrom: 'plan',
    });
  });

  it('declines a missed workout the rider replaced: it does not come back (N6)', () => {
    const missedDay = view('2026-11-03', [monday, thursday]);
    const filled = settleNextRide({}, missedDay);
    expect(filled.workout).toEqual(planned(monday));
    const mine = changeNextRide(filled, { action: 'set', workout: own }, missedDay);
    expect(mine).toEqual({ workout: own, declined: ['intervals.icu:mon'] });
    const out = changeNextRide(mine, { action: 'remove', part: 'workout' }, missedDay);
    expect(out).toEqual({ declined: ['intervals.icu:mon'] });
    expect(offeredPlan(out, missedDay)).toBeUndefined();
  });

  it("offers today's plan while the rider's workout is there", () => {
    expect(offeredPlan({ workout: own }, today)?.workout.id).toBe('wed');
    expect(changeNextRide({ workout: own }, { action: 'take-planned' }, today)).toEqual({
      workout: planned(wednesday),
      workoutFrom: 'plan',
    });
  });

  it('declines the planned entry a finished ride rode, before the rides done name it', () => {
    const next: NextRide = { workout: planned(wednesday), workoutFrom: 'plan', route };
    const finished = {
      state: 'finished',
      sessionId: 's1',
      startedAt: 0,
      finishedAt: 1,
      workout: { planned: { provider: 'intervals.icu', id: 'wed' } },
    } as unknown as ActivityState;
    expect(nextRideAfterFinish(next, finished, view('2026-11-04', [wednesday]))).toEqual({
      route,
      declined: ['intervals.icu:wed'],
    });
  });

  it('forgets declined entries of days the plan has passed', () => {
    expect(
      settleNextRide(
        { declined: ['intervals.icu:wed'] },
        view('2026-11-05', [wednesday, thursday]),
      ),
    ).toEqual({
      workout: planned(thursday),
      workoutFrom: 'plan',
    });
  });
});
