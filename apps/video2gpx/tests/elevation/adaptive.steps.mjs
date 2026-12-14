// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Given, Then, When } from '@cucumber/cucumber';

Given('a road with a steady {int} percent grade along a steep bank', function (grade) {
  this.grade = grade;
});

When('Video2GPX calculates the profile through three nearby bridges', { timeout: 20000 }, function () {
  const script = `
import json, sys
import numpy as np
from tests.cliff_road import cliff_road
from rsm.pipeline.dem import profile_multi

s, samples, bridges, _ = cliff_road(float(sys.argv[1]))
z, _ = profile_multi(s, samples, np.zeros_like(bridges), bridges)
print(json.dumps(z[(s >= 1200) & (s <= 2800)].tolist()))
`;
  this.z = JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-c', script, String(this.grade)], {
    cwd: new URL('../../research/route-shape-matching/', import.meta.url),
    encoding: 'utf8',
  }));
});

Then('each 200 metre grade across the crossing stays within {int} percentage points of the road grade', function (tolerance) {
  const errors = this.z.slice(40).map((height, i) => Math.abs((height - this.z[i]) / 2 - this.grade));
  assert.ok(Math.max(...errors) <= tolerance, `Maximum error: ${Math.max(...errors).toFixed(2)} percentage points`);
});

Given('the multi-source model contributes {int} percent of the estimate', function (percent) {
  this.weight = percent / 100;
});

When('I inspect the elevation method', async function () {
  const { strategyText } = await import('../../src/elevationStats.ts');
  this.method = strategyText(this.weight);
});

Then('the method shows {string}', function (text) {
  assert.equal(this.method, text);
});
