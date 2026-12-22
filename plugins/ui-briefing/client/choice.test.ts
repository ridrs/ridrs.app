// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RideWorkout, Workout } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { difficultyOf, rememberedChoice, resolveForRide, startingAnswers } from './choice.ts';

const workout = (percent: number): Workout => ({
  format: 'ridrs-workout',
  version: 1,
  id: 'w',
  name: 'W',
  sport: 'virtual-ride',
  source: { kind: 'provider' },
  steps: [
    {
      kind: 'interval',
      id: '1',
      intensity: 'interval',
      duration: { kind: 'time', seconds: 600 },
      effort: {
        kind: 'target',
        primary: { unit: 'percent-ftp', start: { low: percent, high: percent } },
      },
    },
  ],
});
const ride = (percent: number): RideWorkout => ({ workout: workout(percent) });

describe('startingAnswers', () => {
  it('asks for everything while nothing is remembered or fixed', () => {
    expect(startingAnswers({}, {}).answers).toEqual({ world: undefined, workout: undefined });
  });

  it('takes a remembered free ride as an answer, not as nothing', () => {
    const { answers } = startingAnswers({ workout: { kind: 'none' } }, {});
    expect(answers).toEqual({ world: null, workout: { kind: 'none' } });
  });

  it('lets what the way in fixed win over what was remembered', () => {
    const { answers, fixed } = startingAnswers(
      { world: { landscape: 'a' }, workout: { kind: 'none' } },
      { world: { landscape: 'b' } },
    );
    expect(answers.world).toEqual({ landscape: 'b' });
    expect(fixed).toEqual({ world: true, workout: false });
  });
});

describe('resolveForRide', () => {
  it('turns 90 % at an FTP of 250 W into 225 W', () => {
    const resolved = resolveForRide(ride(90), { ftp: 250 });
    expect(resolved.ok && JSON.stringify(resolved.ride.workout.steps)).toContain(
      '"unit":"watts","start":{"low":225,"high":225}',
    );
  });

  it('refuses a % FTP workout without an FTP', () => {
    expect(resolveForRide(ride(90), {})).toEqual({ ok: false, refusal: 'no-ftp' });
  });
});

describe('rememberedChoice', () => {
  it('remembers a planned entry as its library workout, or as none', () => {
    const planned = {
      state: 'found',
      ride: { ...ride(90), planned: { provider: 'p', id: '1' } },
    } as const;
    expect(rememberedChoice(undefined, planned, undefined).workout).toEqual({ kind: 'none' });
    const withLibrary = {
      state: 'found',
      ride: { ...planned.ride, library: { from: 'ridrs', workoutId: 'w' } },
    } as const;
    expect(rememberedChoice(undefined, withLibrary, undefined).workout).toEqual({
      kind: 'library',
      from: 'ridrs',
      workoutId: 'w',
    });
  });
});

describe('difficultyOf', () => {
  const route = (km: number, ascent: number, level?: string) => ({
    distance: km * 1000,
    ascent,
    tags: level ? { level } : {},
  });

  it("takes the route's own level where it is known", () => {
    expect(difficultyOf(route(10, 0, 'Hard'), undefined)).toBe('hard');
  });

  it.each([
    [18, 120, 'easy'],
    [60, 120, 'moderate'],
    [101.8, 2350, 'hard'],
    [180, 4500, 'extreme'],
  ] as const)('rates %s km with %s m climbed', (km, ascent, level) => {
    expect(difficultyOf(route(km, ascent), undefined)).toBe(level);
  });

  it('rates a workout by its training load, whatever the route', () => {
    expect(difficultyOf(route(180, 4500), { trainingLoad: 30 })).toBe('easy');
    expect(difficultyOf(undefined, { trainingLoad: 69 })).toBe('moderate');
    expect(difficultyOf(undefined, { trainingLoad: 120 })).toBe('hard');
    expect(difficultyOf(undefined, { trainingLoad: 200 })).toBe('extreme');
  });

  it('says nothing where nothing is known', () => {
    expect(difficultyOf(undefined, undefined)).toBeUndefined();
    expect(difficultyOf(route(18, 120), {})).toBeUndefined();
  });
});
