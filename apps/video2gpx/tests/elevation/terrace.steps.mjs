// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Given, Then, When } from '@cucumber/cucumber';

function calculate(road) {
  const script = 'import json, sys\nfrom tests.terrace_road import calculate\nprint(json.dumps(calculate(**json.loads(sys.argv[1]))))';
  return JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-c', script, JSON.stringify(road)], {
    cwd: new URL('../../research/route-shape-matching/', import.meta.url),
    encoding: 'utf8',
  }));
}

Given('a road with a steady {int} percent grade on a terrace in a steep slope', function (grade) {
  this.road = { grade };
});
Given('the route wanders up to {int} metres to either side of the road', function (metres) {
  this.road.wander = metres;
});
Given('the laser data has a gap of {int} metres', function (metres) {
  this.road.gap = metres;
});
Given('the laser data has a gap of {int} metres in which the road climbs a hump', function (metres) {
  Object.assign(this.road, { gap: metres, hump: 4 });
});
Given('a 3D road axis {int} metres higher than the laser', function (metres) {
  this.road.axis = metres;
});
Given('a bridge of {int} metres over a valley {int} metres deep', function (length, depth) {
  Object.assign(this.road, { bridge: length, drop: depth });
});
Given('the laser shows a level {int} metres lower for {int} metres', function (depth, length) {
  Object.assign(this.road, { drop: depth, dropLength: length });
});
Given('a road in Spain with heights in whole metres', function () {
  this.road = { grade: 5, source: 'es_mdt05', wander: 3 };
});

When('Video2GPX calculates the laser profile', { timeout: 20000 }, function () {
  this.profile = calculate(this.road);
});
When('Video2GPX calculates the profile with and without terraces', { timeout: 40000 }, function () {
  this.profiles = [true, false].map((terrace) => calculate({ ...this.road, terrace }).z);
});

Then('each {int} metre grade stays within {int} percentage points of the road grade', function (window, tolerance) {
  const { z } = this.profile, k = window / 5;
  const errors = z.slice(k).map((h, i) => Math.abs((h - z[i]) / window * 100 - this.road.grade));
  assert.ok(Math.max(...errors) <= tolerance, `Maximum error: ${Math.max(...errors).toFixed(2)} percentage points`);
});
Then('the heights stay within {float} metres of the terrace', function (tolerance) {
  const errors = this.profile.z.map((h, i) => Math.abs(h - this.profile.truth[i]));
  const worst = errors.indexOf(Math.max(...errors));
  assert.ok(errors[worst] <= tolerance, `${errors[worst].toFixed(2)} m at ${worst * 5} m`);
});
Then('no {int} metre step at the edge of the gap is steeper than {int} percent', function (step, percent) {
  const { z, inside } = this.profile;
  const edges = inside.flatMap((v, i) => (i && v !== inside[i - 1] ? [i] : []));
  assert.equal(edges.length, 2);
  for (const edge of edges) for (let i = edge - 4; i <= edge + 4; i++) {
    const grade = Math.abs(z[i] - z[i - 1]) / step * 100;
    assert.ok(grade <= percent, `${grade.toFixed(1)} percent at ${i * 5} m`);
  }
});
Then(/^the method (inside|outside) the gap is "([^"]*)"$/, function (where, method) {
  const { inside, methods } = this.profile;
  const found = new Set(methods.filter((_, i) => inside[i] === (where === 'inside')));
  assert.deepEqual([...found], [method]);
});
Then('both profiles are identical', function () {
  assert.deepEqual(this.profiles[0], this.profiles[1]);
});
Then('the method {string} reads {string}', async function (method, text) {
  const { strategyText } = await import('../../src/elevationStats.ts');
  assert.equal(strategyText(0, 0, method), text);
});
