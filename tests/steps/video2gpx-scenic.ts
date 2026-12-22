// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';

function ride() {
  const gpxPoints = Array.from({ length: 72001 }, (_, i) => ({
    t: i / 10,
    lat: 40.1,
    lon: 14 + i / 1000000,
    arc_m: i / 10,
    in_gap: i >= 300 && i < 390,
    confidence: 1,
    heading: 90,
  }));
  return { gpxPoints, points: gpxPoints.filter((_, i) => i % 10 === 0) };
}

interface Example {
  ride: ReturnType<typeof ride>;
  payload: { qc: { checks: { id: string; value: { max_gap_s: number } }[] } };
}
const job = { video_id: 'ScenicTest1' };
Given('a Video2GPX result with a two-hour 10 Hz camera track', function (this: Example) {
  this.ride = ride();
});
When('I export the checked ride for Scenic', async function (this: Example) {
  const { buildPayload, freshQc, qcChecks } = await import(
    new URL('../../apps/video2gpx/src/atlas.ts', import.meta.url).href
  );
  const state = freshQc(this.ride.points, null);
  state.viewed = { start: true, turn: true, end: true };
  const input = {
    ...this.ride,
    job,
    state,
    verdict: 'confident',
    verdict_basis: 'test',
    pipeline_hash: 'test',
    app_version: 'test',
    vehicle: 'car',
    offset_m: 1,
    standstills: [],
    cutTimes: [],
    elevation: { state: 'current' },
    eleAt: (s: number) => s,
  };
  this.payload = buildPayload({ ...input, items: qcChecks(input) });
});
Then('Scenic accepts every tenth of a second and its height', async function (this: Example) {
  const { validateResult } = await import(
    new URL('../../web/scenic/src/video2gpx.js', import.meta.url).href
  );
  const { track } = validateResult(this.payload, job, { durationS: 7200 });
  assert.equal(track.t.length, 72001);
  assert.deepEqual(
    track.t,
    this.ride.gpxPoints.map((p) => p.t),
  );
  assert.deepEqual(track.e, track.t);
  assert.deepEqual(track.c[1], [14.000001, 40.1]);
});
Then('the gap check still counts seconds', function (this: Example) {
  assert.equal(this.payload.qc.checks.find((q) => q.id === 'coverage')?.value.max_gap_s, 9);
});
