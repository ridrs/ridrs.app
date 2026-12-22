// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ActivityState, NextRide } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { rodeNextRide } from './rode.ts';

describe('a finished ride and the next ride', () => {
  const world = { landscape: 'demo/landscape', route: 'short-loop' };
  const workout = {
    workout: { name: 'Sweet Spot' },
    library: { from: 'ridrs', workoutId: 'w1' },
  } as unknown as NonNullable<Extract<ActivityState, { state: 'finished' }>['workout']>;
  const finished = (
    extra: Partial<Extract<ActivityState, { state: 'finished' }>>,
  ): ActivityState => ({
    state: 'finished',
    sessionId: 's1',
    startedAt: 0,
    endedAt: 1,
    ...extra,
  });
  const next: NextRide = {
    workout: { kind: 'library', from: 'ridrs', workoutId: 'w1', name: 'Sweet Spot' },
    route: { offer: 'demo/short-loop', world, title: 'Short loop' },
  };

  it('is ridden when the workout and the route were', () => {
    expect(rodeNextRide(next, finished({ world, workout }))).toBe(true);
  });

  it('is not ridden with another route, without the workout, or before the ride finished', () => {
    expect(rodeNextRide(next, finished({ world: { ...world, route: 'other' }, workout }))).toBe(
      false,
    );
    expect(rodeNextRide(next, finished({ world }))).toBe(false);
    expect(
      rodeNextRide(next, {
        state: 'paused',
        sessionId: 's1',
        startedAt: 0,
        pausedAt: 1,
        reason: 'interrupted',
        world,
        workout,
      }),
    ).toBe(false);
  });

  it('asks only for what it holds, and an empty one is never ridden', () => {
    expect(rodeNextRide({ route: next.route }, finished({ world }))).toBe(true);
    expect(rodeNextRide({ workout: next.workout }, finished({ workout }))).toBe(true);
    expect(rodeNextRide({}, finished({ world, workout }))).toBe(false);
  });

  it('matches a planned workout by its entry', () => {
    const planned: NextRide = {
      workout: {
        kind: 'planned',
        from: 'intervals.icu',
        id: 'e7',
        name: 'Threshold',
        date: '2026-11-05',
      },
    };
    const ridden = { ...workout, planned: { provider: 'intervals.icu', id: 'e7' } };
    expect(rodeNextRide(planned, finished({ workout: ridden }))).toBe(true);
    expect(rodeNextRide(planned, finished({ workout }))).toBe(false);
  });
});
