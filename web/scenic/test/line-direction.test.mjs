// SPDX-License-Identifier: AGPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrowRuns } from '../site/lib/line-direction.js';

// A road about 2.2 km long going east at 45° N, and pieces of it.
const east = [[7.0, 45.0], [7.01, 45.0], [7.02, 45.0], [7.028, 45.0]];
const west = [...east].reverse();
const lenKm = (c) => c.slice(1).reduce((s, p, i) => s + Math.hypot((p[0] - c[i][0]) * Math.cos(45 * Math.PI / 180), p[1] - c[i][1]) * 111.32, 0);

test('a video alone keeps its whole line, in its own direction', () => {
  const runs = arrowRuns([{ id: 'a', coords: east, loc: 2 }]);
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0].coords[0], east[0]);
  assert.deepEqual(runs[0].coords.at(-1), east.at(-1));
  assert.equal(runs[0].id, 'a');
  assert.equal(runs[0].loc, 2);
});

test('two videos the same way both keep their arrows', () => {
  const runs = arrowRuns([{ id: 'a', coords: east }, { id: 'b', coords: east.map(([x, y]) => [x, y + 0.0001]) }]);
  assert.deepEqual(runs.map((r) => r.id), ['a', 'b']);
  for (const r of runs) assert.ok(Math.abs(lenKm(r.coords) - lenKm(east)) < 0.01);
});

test('videos in both directions on the same road get no arrows', () => {
  // the other way, 15 m off (other lane, GPS noise)
  const runs = arrowRuns([{ id: 'a', coords: east }, { id: 'b', coords: west.map(([x, y]) => [x, y + 0.00013]) }]);
  assert.equal(runs.length, 0);
});

test('only the shared part loses its arrows', () => {
  // b rides the middle kilometre of a's road the other way
  const runs = arrowRuns([{ id: 'a', coords: east }, { id: 'b', coords: [[7.018, 45.0], [7.008, 45.0]] }]);
  const a = runs.filter((r) => r.id === 'a');
  assert.equal(a.length, 2);
  assert.ok(a[0].coords.at(-1)[0] <= 7.0085 && a[1].coords[0][0] >= 7.0175);
  assert.equal(runs.filter((r) => r.id === 'b').length, 0);
});

test('a road the other way 300 m off is another road', () => {
  const runs = arrowRuns([{ id: 'a', coords: east }, { id: 'b', coords: west.map(([x, y]) => [x, y + 0.0027]) }]);
  assert.deepEqual(runs.map((r) => r.id), ['a', 'b']);
});

test('lines without two points are skipped', () => {
  assert.deepEqual(arrowRuns([{ id: 'a', coords: [[7, 45]] }, { id: 'b', coords: [] }]), []);
});
