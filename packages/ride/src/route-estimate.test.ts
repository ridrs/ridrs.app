// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AthleteProfile, RouteOffer } from '@ridrs/contracts';
import { expect, it } from 'vitest';
import { routeEstimator } from './route-estimate.ts';

const estimateRoute = (offer: RouteOffer, athlete?: AthleteProfile) =>
  routeEstimator(athlete)(offer);

const course: RouteOffer = {
  id: 'a/b',
  kind: 'route',
  title: 'Hill',
  distance: 10000,
  ascent: 400,
  sparkline: [0, 400, 0],
  tags: {},
  world: { landscape: 'a/course' },
  availability: { state: 'ready' },
};

it('uses each slope, FTP and total mass for a ride estimate', () => {
  const personal = estimateRoute(course, { ftp: 250, weight: 72 });
  expect(personal).toMatchObject({ watts: 175, uphill: 8 });
  expect(personal.seconds).toBeLessThan(
    estimateRoute(course, { ftp: 150, weight: 72 }).seconds ?? 0,
  );
  expect(personal.seconds).toBeLessThan(
    estimateRoute(course, { ftp: 250, weight: 92 }).seconds ?? 0,
  );
  expect(personal.seconds).toBeGreaterThan(
    estimateRoute({ ...course, ascent: 0, sparkline: [0, 0] }, { ftp: 250, weight: 72 }).seconds ??
      0,
  );
});

it('falls back to the catalogue or a reference effort and leaves an endless course open', () => {
  expect(estimateRoute({ ...course, duration: 987 })).toEqual({ seconds: 987, uphill: 8 });
  expect(estimateRoute(course).watts).toBe(140);
  expect(estimateRoute({ ...course, kind: 'world' }, { ftp: 200 }).seconds).toBeUndefined();
});
