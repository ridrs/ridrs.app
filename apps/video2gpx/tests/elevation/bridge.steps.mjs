// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Given, Then, When } from '@cucumber/cucumber';

Given('a level bridge followed by a {int} percent climb', function (grade) {
  this.climb = grade;
});

When('the road profile is calculated from terrain alone', { timeout: 20000 }, function () {
  const script = `
import json, sys
import numpy as np
from rsm.pipeline.dem import profile_multi

s = np.arange(0, 1005, 5)
bridge = (s >= 480) & (s <= 500)
terrain = 100 + np.maximum(s - 500, 0) * float(sys.argv[1]) / 100
terrain[bridge] -= 20  # ground below the deck
z = np.tile(terrain[:, None], (1, 3))
samples = dict(cop=dict(z=z, o=np.array([-15, 0, 15]), sigma=2, dsm=True, px=30),
               flm=np.zeros_like(z), dtm=dict(z=z, o=np.array([-2, 0, 2]), sigma=0.5, dsm=False, px=2, kind="dtm"))
profile, _ = profile_multi(s, samples, np.zeros_like(bridge), bridge)
print(json.dumps(profile[90:111:10].tolist()))
`;
  this.heights = JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-c', script, String(this.climb)], {
    cwd: new URL('../../research/route-shape-matching/', import.meta.url),
    encoding: 'utf8',
  }));
});

Then(/^the 50 metre grade (ending|starting) at the bridge exit is within ([\d.]+) points of (\d+) percent$/, function (side, tolerance, expected) {
  const i = side === 'ending' ? 0 : 1;
  const grade = 2 * (this.heights[i + 1] - this.heights[i]);
  assert.ok(Math.abs(grade - Number(expected)) <= Number(tolerance), `Got ${grade}%`);
});

Given('a GPX with sub-second samples and an extra standstill point', function () {
  this.exportCase = 'projects::tests::elevation_on_the_gpx_grid';
});

When('I export the calculated elevations', { timeout: 600000 }, function () {
  this.exportResult = execFileSync('cargo', [
    'test', '--locked', '--manifest-path', 'src-tauri/Cargo.toml', '--lib', this.exportCase, '--', '--exact',
  ], { encoding: 'utf8' });
});

Then('every point has the height at its position on the route', function () {
  assert.match(this.exportResult, /1 passed; 0 failed/);
});
