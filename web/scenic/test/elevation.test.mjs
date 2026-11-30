// SPDX-License-Identifier: AGPL-3.0-or-later
// The one rule for a video's heights (src/elevation.js): the synced track's own heights before the route's profile, with the source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elevationBlock, elevationOf, heightsAlong, ELEVATION_CREDIT } from '../src/elevation.js';

const LON_PER_M = 1 / (111320 * Math.cos(Math.PI / 4));
// 500 s at 10 m/s, 2 % up: 5 km, 0 → 100 m
const n = 501;
const track = { v: 1, t: Array.from({ length: n }, (_, i) => i), c: Array.from({ length: n }, (_, i) => [7 + i * 10 * LON_PER_M, 45]), e: Array.from({ length: n }, (_, i) => i * 0.2) };
const route = { distance_km: 5.1, ascent_m: 90, descent_m: 2, min_ele_m: 1, max_ele_m: 91, max_gradient: 3.1, profile: '[[0,1],[2.5,40],[5.1,91]]', ele_source: 'copernicus_glo30' };

test('the track\'s own heights win over the route profile', () => {
  const el = elevationOf({ track, route });
  assert.equal(el.from, 'track');
  assert.equal(el.source, 'video2gpx');
  assert.equal(el.credit, ELEVATION_CREDIT.video2gpx);
  assert.equal(el.profile.length, n, 'full profile, one point per video second');
  assert.ok(Math.abs(el.distance_m - 5000) < 10, String(el.distance_m));
  assert.equal(el.duration_s, 500);
  assert.deepEqual([el.min_ele_m, el.max_ele_m, el.descent_m], [0, 100, 0]);
  assert.ok(Math.abs(el.ascent_m - 100) <= 3);
  assert.ok(Math.abs(el.max_gradient - 2) < 0.1);
  const b = elevationBlock(el);
  assert.equal(b.source, 'video2gpx');
  assert.equal(b.profile.length, 400, 'the API profile is thinned');
  assert.deepEqual(heightsAlong(el, track), track.e);
});

test('without track heights: the route profile, its source and credit', () => {
  for (const t of [null, { t: track.t, c: track.c }, { ...track, e: track.e.slice(1) }]) {
    const el = elevationOf({ track: t, route });
    assert.equal(el.from, 'route');
    assert.equal(el.source, 'copernicus_glo30');
    assert.match(el.credit, /^Copernicus DEM GLO-30/);
    assert.equal(el.distance_m, 5100);
    assert.equal(el.duration_s, null);
  }
  assert.deepEqual(elevationBlock(elevationOf({ route })),
    { ascent_m: 90, descent_m: 2, min_ele_m: 1, max_ele_m: 91, max_gradient: 3.1, profile: [[0, 1], [2.5, 40], [5.1, 91]], source: 'copernicus_glo30' });
  assert.equal(elevationOf({ route: { ...route, profile: [[0, 1], [1, 2]] } }).profile.length, 2, 'profile as array too');
  assert.equal(elevationOf({ route: { ...route, ele_source: 'creator_gpx' } }).credit, ELEVATION_CREDIT.creator_gpx);
  assert.equal(elevationOf({ route: { ...route, ele_source: null } }).source, 'copernicus_glo30', 'unknown source: the pipeline DEM');
  // heights along a track without e: the route profile by km, scaled to the profile's length (ends match)
  const h = heightsAlong(elevationOf({ track: { t: track.t, c: track.c }, route }), { t: track.t, c: track.c });
  assert.equal(h.length, n);
  assert.deepEqual([h[0], h.at(-1)], [1, 91]);
});

test('neither: no heights', () => {
  assert.equal(elevationOf({ track: { t: [0, 1], c: [[7, 45], [7.001, 45]] }, route: { profile: null } }), null);
  assert.equal(elevationOf({ route: { profile: '[[0,1]]' } }), null, 'one point is no profile');
  assert.equal(elevationOf(), null);
  assert.equal(elevationBlock(null), null);
  assert.equal(heightsAlong(null, track), null);
});
