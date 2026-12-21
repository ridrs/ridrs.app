// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';

const roadModule = new URL('../../apps/video2gpx/src/continuous.ts', import.meta.url).href;
interface RoadExample {
  pieces: object[];
  video: string;
}

Given(
  'the first Video2GPX shot stops at 400 m and the second starts at 500 m',
  function (this: RoadExample) {
    this.pieces = [
      {
        from_m: 0,
        to_m: 400,
        kind: 'video',
        anchors: [
          [0, 30],
          [400, 70],
        ],
      },
      { from_m: 400, to_m: 500, kind: 'road', reason: 'cut' },
      {
        from_m: 500,
        to_m: 600,
        kind: 'video',
        anchors: [
          [500, 72],
          [600, 82],
        ],
      },
    ];
  },
);

Then(
  'the Video2GPX preview at {int} m shows second {int}',
  async function (this: RoadExample, m: number, time: number) {
    const { frameAt } = await import(roadModule);
    assert.equal(frameAt(this.pieces, m), time);
  },
);

Then(
  'the Video2GPX preview has no frame at {int} m or {int} m',
  async function (this: RoadExample, first: number, last: number) {
    const { frameAt } = await import(roadModule);
    for (const m of [first, last]) assert.equal(frameAt(this.pieces, m), undefined);
  },
);

Given('a local Video2GPX recording of {string}', function (this: RoadExample, id: string) {
  this.video = id;
});

Then('only its matching Scenic job can be attached', async function (this: RoadExample) {
  const { checkJob } = await import(roadModule);
  const job = { video_id: this.video, url: `https://youtu.be/${this.video}`, duration_s: 200 };
  const path = `/videos/${this.video}-2160p60.mkv`;
  checkJob(job, path, 200, [{ t: 10 }]);
  assert.throws(() => checkJob(job, '/videos/ABCDEFGHIJZ.mp4', 200, []));
  assert.throws(() => checkJob(job, path, 100, []));
});

Then('a different trim cannot reuse its road approval', async () => {
  const { reviewKey } = await import(roadModule);
  const input = { start: 30, end: 100, result: 'a', video_id: 'ABCDEFGHIJK', slow: [] };
  const key = reviewKey(input, 'elevation');
  assert.notEqual(key, reviewKey({ ...input, start: 31 }, 'elevation'));
  assert.notEqual(key, reviewKey(input, 'recomputed'));
});
