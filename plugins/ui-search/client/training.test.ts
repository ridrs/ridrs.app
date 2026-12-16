// SPDX-License-Identifier: AGPL-3.0-or-later

import type { CompletedWorkout, LibraryWorkout, RouteOffer } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { courses, findTraining, session } from './training.ts';

const route = (id: string, changes: Partial<RouteOffer> = {}): RouteOffer => ({
  id: `provider/${id}`, title: id, kind: 'route', world: { landscape: 'provider/course', route: id },
  distance: 15000, ascent: 150, tags: { country: 'France' }, availability: { state: 'ready' },
  sparkline: [0, 150, 0], ...changes,
});
const entry: LibraryWorkout = {
  id: 'a', name: 'Tempo', sport: 'ride',
  steps: [{ kind: 'interval', id: 'a', duration: { kind: 'time', seconds: 1800 },
    effort: { kind: 'target', primary: { unit: 'watts', start: { low: 200, high: 200 } } } }],
};
const ride = (id: string, startedAt: number): CompletedWorkout => ({
  id, startedAt, name: 'Ride', sport: 'ride', date: '2026-12-01', worlds: [route(id).world],
});

describe('training search', () => {
  it('uses the entire time budget, closest first, and excludes open courses and overages', () => {
    const list = courses([route('A', { duration: 3599 }), route('B', { duration: 3600 }),
      route('C', { duration: 3601 }), route('D', { kind: 'world' })], undefined, []);
    expect(findTraining(list, '', undefined, { minutes: 60 }).map((r) => r.name)).toEqual(['B', 'A']);
  });

  it('intersects the terrain, country, distance, ascent and rising grade', () => {
    const list = courses([route('yes'), route('flat', { ascent: 149 }), route('elsewhere', { tags: {} }),
      route('far', { distance: 16000, ascent: 200 }), route('high', { ascent: 300 }),
      route('steep', { sparkline: [0, 450, 0] }), route('unknown', { sparkline: undefined })], undefined, []);
    expect(findTraining(list, '', 'route', { terrain: 'hilly', distance: 15, country: 'France', ascent: 250, grade: 5 })
      .map((r) => r.name)).toEqual(['yes']);
  });

  it('uses hidden video dependencies for offline status, independently of coverage', () => {
    const track = route('gpx', { videos: { offers: ['provider/video'], count: 1, share: 0.6 } });
    const video = route('video', { kind: 'video', onlyInRoutes: true });
    const streamed = courses([track, { ...video, availability: { state: 'ready', streamed: true } }], undefined, []);
    expect(streamed).toMatchObject([{ video: 60, offline: false }]);
    expect(findTraining(streamed, '', 'route', { offline: true })).toEqual([]);
    expect(courses([track, video], undefined, [])).toMatchObject([{ video: 60, offline: true }]);
  });

  it('uses the latest visit and never marks missing history as unridden', () => {
    const offers = [route('A'), route('B'), route('C')];
    const list = courses(offers, undefined, [ride('B', 1), ride('A', 2), ride('B', 3)]);
    expect(findTraining(list, '', 'route', { history: 'ridden' }).map((r) => r.name)).toEqual(['B', 'A']);
    expect(findTraining(list, '', 'route', { history: 'new' }).map((r) => r.name)).toEqual(['C']);
    expect(findTraining(courses(offers, undefined, undefined), '', 'route', { history: 'new' })).toEqual([]);
  });

  it('resolves watt targets with the chosen FTP and zone bounds, leaving unknowns out', () => {
    const trained = session('provider', 'Library', entry, { ftp: 250, powerZones: [{ upTo: 80 }, {}] });
    expect(trained).toMatchObject({ load: 32, zones: [1], seconds: 1800 });
    const list = [trained, session('provider', 'Library', entry)];
    expect(findTraining(list, ' Tempo ', 'workout', { zone: 1, load: 'low', minutes: 30 })).toEqual([trained]);
    expect(findTraining(list, '', 'workout', { zone: 2 })).toEqual([]);
    expect(findTraining(list, '', 'workout', { goal: 'tempo' })).toEqual([]);
  });
});
