// SPDX-License-Identifier: AGPL-3.0-or-later

import type { CompletedWorkout, LibraryWorkout, RouteOffer } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { de } from './i18n/de.ts';
import { courses, findTraining, session } from './training.ts';

const route = (id: string, changes: Partial<RouteOffer> = {}): RouteOffer => ({
  id: `provider/${id}`,
  title: id,
  kind: 'route',
  world: { landscape: 'provider/course', route: id },
  distance: 15000,
  ascent: 150,
  tags: { country: 'France' },
  availability: { state: 'ready' },
  sparkline: [0, 150, 0],
  ...changes,
});
const entry: LibraryWorkout = {
  id: 'a',
  name: 'Tempo',
  sport: 'ride',
  steps: [
    {
      kind: 'interval',
      id: 'a',
      duration: { kind: 'time', seconds: 1800 },
      effort: { kind: 'target', primary: { unit: 'watts', start: { low: 200, high: 200 } } },
    },
  ],
};
const ride = (id: string, startedAt: number): CompletedWorkout => ({
  id,
  startedAt,
  name: 'Ride',
  sport: 'ride',
  date: '2026-12-01',
  worlds: [route(id).world],
});

describe('training search', () => {
  it('combines name fragments with complete country, folder or goal labels', () => {
    const list = courses([route('Col de Prémol'), route('Lahntal - Marburg')], undefined, []);
    expect(findTraining(list, 'frankreich premol', {}, de)).toEqual([list[0]]);
    expect(findTraining(list, 'france premol', { country: 'Germany' }, de)).toEqual([]);
    expect(findTraining(list, 'marburg -', {}, de)).toEqual([]);

    const workouts = [
      { ...session('local', { ...entry, folder: 'Low cadence' }), goal: 'sweet-spot' as const },
    ];
    expect(findTraining(workouts, 'sweet', {})).toEqual([]);
    expect(findTraining(workouts, 'sweet spot temp', {})).toEqual(workouts);
    expect(findTraining(workouts, 'low cadence', {})).toEqual(workouts);
    expect(findTraining(workouts, 'cadence', {})).toEqual([]);
  });

  it('uses the entire time budget, closest first, and excludes open courses and overages', () => {
    const list = courses(
      [
        route('A', { duration: 3599 }),
        route('B', { duration: 3600 }),
        route('C', { duration: 3601 }),
        route('D', { kind: 'world' }),
      ],
      undefined,
      [],
    );
    expect(findTraining(list, '', { minutes: { to: 60 } }).map((r) => r.name)).toEqual(['B', 'A']);
  });

  it('intersects the terrain, country, distance, ascent and rising grade', () => {
    const list = courses(
      [
        route('yes'),
        route('flat', { ascent: 149 }),
        route('elsewhere', { tags: {} }),
        route('far', { distance: 16000, ascent: 200 }),
        route('high', { ascent: 300 }),
        route('steep', { sparkline: [0, 450, 0] }),
        route('unknown', { sparkline: undefined }),
      ],
      undefined,
      [],
    );
    expect(
      findTraining(list, '', {
        terrain: 'hilly',
        distance: { to: 15 },
        country: 'France',
        ascent: { to: 250 },
        grade: { to: 5 },
      }).map((r) => r.name),
    ).toEqual(['yes']);
  });

  it('checks both ends inclusively in catalogue units, without rounding the duration', () => {
    const list = courses(
      [
        route('short', { duration: 1799 }),
        route('lower', { duration: 1800 }),
        route('upper', { duration: 3600 }),
        route('over', { duration: 3601 }),
      ],
      undefined,
      [],
    );
    const bounds = {
      minutes: { from: 30, to: 60 },
      distance: { from: 15, to: 15 },
      ascent: { from: 150, to: 150 },
      grade: { from: 2, to: 2 },
    };
    expect(findTraining(list, '', bounds).map((r) => r.name)).toEqual(['upper', 'lower']);
    for (const [key, from] of [
      ['distance', 16],
      ['ascent', 151],
      ['grade', 3],
    ] as const) {
      expect(findTraining(list, '', { [key]: { from } })).toEqual([]);
    }
  });

  it('keeps unknown load only without a load constraint', () => {
    const sample = session('provider', entry);
    const list = [49, 50, 100, 101, undefined].map((load) => ({ ...sample, load }));
    expect(findTraining(list, '', { load: { from: 50, to: 100 } })).toEqual(list.slice(1, 3));
    expect(findTraining(list, '', { load: { from: 101 } })).toEqual([list[3]]);
    expect(findTraining(list, '', {})).toHaveLength(5);
  });

  it('uses hidden video dependencies for offline status, independently of coverage', () => {
    const track = route('gpx', { videos: { offers: ['provider/video'], count: 1, share: 0.6 } });
    const video = route('video', { kind: 'video', onlyInRoutes: true });
    const streamed = courses(
      [track, { ...video, availability: { state: 'ready', streamed: true } }],
      undefined,
      [],
    );
    expect(streamed).toMatchObject([{ video: 60, offline: false }]);
    expect(findTraining(streamed, '', { offline: true })).toEqual([]);
    expect(courses([track, video], undefined, [])).toMatchObject([{ video: 60, offline: true }]);
  });

  it('uses the latest visit and never marks missing history as unridden', () => {
    const offers = [route('A'), route('B'), route('C')];
    const list = courses(offers, undefined, [ride('B', 1), ride('A', 2), ride('B', 3)]);
    expect(findTraining(list, '', { history: 'ridden' }).map((r) => r.name)).toEqual(['B', 'A']);
    expect(findTraining(list, '', { history: 'new' }).map((r) => r.name)).toEqual(['C']);
    expect(findTraining(courses(offers, undefined, undefined), '', { history: 'new' })).toEqual([]);
  });

  it('resolves watt targets with the chosen FTP and zone bounds, leaving unknowns out', () => {
    const trained = session('provider', entry, { ftp: 250, powerZones: [{ upTo: 80 }, {}] });
    expect(trained).toMatchObject({ load: 32, zones: [1], seconds: 1800 });
    const list = [trained, session('provider', entry)];
    expect(
      findTraining(list, ' Tempo ', { zone: 1, load: { to: 50 }, minutes: { to: 30 } }),
    ).toEqual([trained]);
    expect(findTraining(list, '', { zone: 2 })).toEqual([]);
    expect(findTraining(list, '', { goal: 'tempo' })).toEqual([]);
  });
});
