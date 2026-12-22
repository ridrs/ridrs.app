// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';

function example() {
  return {
    samples: [
      [1, 0, 0],
      [1.25, 2, 0],
    ],
    poses: [0, 2].map((distance) => ({
      distance,
      t: 1 + distance / 8,
      block: 1,
      kind: 'visual',
      C: [2, 90, -distance],
      R: [
        [1, 0, 0],
        [0, -1, 0],
        [0, 0, -1],
      ],
    })),
  };
}

interface CameraExample {
  track: ReturnType<typeof example>;
}

const moduleUrl = new URL('../../apps/video2gpx/src/worldComparison.ts', import.meta.url);

Given('a reconstructed camera beside a Video2GPX route', function (this: CameraExample) {
  this.track = example();
});

Then('the route view follows the camera between poses', async function (this: CameraExample) {
  const { atDistance } = await import(moduleUrl.href);
  assert.deepEqual(atDistance(this.track, 1), { x: 2, z: -1 });
  assert.equal(atDistance(this.track, 3), null);
});

Then('the video comparison uses the reconstructed position', async function (this: CameraExample) {
  const { atTime } = await import(moduleUrl.href);
  const position = atTime(this.track, 1.125);
  assert.deepEqual(position.C, [2, 90, -1]);
  assert.equal(position.kind, 'visual');
});

Then('a cut disconnects the camera in both views', async function (this: CameraExample) {
  const { atTime, atDistance, cameraPath } = await import(moduleUrl.href);
  assert.equal(cameraPath(this.track).length, 6);
  const next = this.track.samples[1];
  assert.ok(next);
  next[2] = 1;
  assert.equal(atTime(this.track, 1.125), null);
  assert.equal(atDistance(this.track, 1), null);
  assert.equal(cameraPath(this.track).length, 0);
  assert.equal(cameraPath(this.track, true).length, 0);
});

Then(
  'the Video2GPX camera label identifies an automatic fit and its coverage',
  async function (this: CameraExample) {
    const { cameraLabel } = await import(moduleUrl.href);
    assert.match(cameraLabel(this.track), /importiert/i);
    assert.match(cameraLabel({ ...this.track, automatic: { frames: 4, accepted: 2 } }), /F5.*50/);
    assert.match(
      cameraLabel({ ...this.track, automatic: { frames: 4, accepted: 2 } }),
      /2 direkt bildgestützt/,
    );
    assert.match(cameraLabel({ ...this.track, poses: [] }), /Route/);
  },
);

Then(
  'a checked frame refines playback without moving the route or bridging cuts',
  async function (this: CameraExample) {
    const { atTime, atDistance, cameraLabel } = await import(moduleUrl.href);
    const track = {
      ...this.track,
      frames: [[1.125, 1, 2.04, 90, -1, 0, 0, 0, 1, 0.6]],
    };
    const pose = atTime(track, 1.125);
    assert.deepEqual(pose.C, [2.04, 90, -1]);
    assert.equal(pose.kind, 'tracked');
    assert.match(cameraLabel(track), /1 Einzelbild/);
    assert.deepEqual(atDistance(track, 1), { x: 2, z: -1 });
    const next = track.samples[1];
    assert.ok(next);
    next[2] = 1;
    assert.equal(atTime(track, 1.125), null);
  },
);

Then(
  'a local final pose extends playback only inside its shot',
  async function (this: CameraExample) {
    const { atTime } = await import(moduleUrl.href);
    const track = {
      ...this.track,
      samples: [...this.track.samples, [1.35, 3, 0]],
      frames: [[1.35, 1, 2.01, 90, -3, 0, 0, 0, 1, 0.6, 1]],
    };
    assert.equal(atTime(track, 1.35).kind, 'local');
    track.samples[2] = [1.35, 3, 1];
    assert.equal(atTime(track, 1.35).C, undefined);
  },
);

Then(
  'the first and last frame retain their poses despite rounding',
  async function (this: CameraExample) {
    const { atTime } = await import(moduleUrl.href);
    const track = {
      ...this.track,
      samples: [[0.996, 0, 0], ...this.track.samples, [1.251, 2, 0]],
      frames: [
        [0.996, 1, 2, 90, 0, 0, 0, 0, 1, -2, 0],
        [1.251, 1, 2, 90, -2, 0, 0, 0, 1, -1, 0],
      ],
    };
    assert.deepEqual(atTime(track, 0.996).C, [2, 90, 0]);
    assert.deepEqual(atTime(track, 1.251).C, [2, 90, -2]);
    track.samples[0] = [0.996, 0, 1];
    assert.equal(atTime(track, 0.996).C, undefined);
  },
);

Then(
  'the camera label distinguishes visual odometry from legacy fits',
  async function (this: CameraExample) {
    const { cameraLabel } = await import(moduleUrl.href);
    const label = cameraLabel({
      ...this.track,
      automatic: { method: 'flow', frames: 10, accepted: 8 },
    });
    assert.match(label, /Bildspuren.*80/);
    assert.doesNotMatch(label, /F5/);
  },
);

Then('after route refinement the camera can be rerun before the GPX is written', async () => {
  const anchors = new URL('../../apps/video2gpx/src/anchors.ts', import.meta.url);
  const { STEP_IDS, rerunChoices, rerunArgs } = await import(anchors.href);
  assert.deepEqual(STEP_IDS.slice(5), ['refine', 'camera', 'gpx']);
  const done = Object.fromEntries(STEP_IDS.slice(0, 6).map((id: string) => [id, true]));
  assert.equal(rerunChoices(done).at(-1), 'camera');
  assert.equal(rerunChoices({ ...done, camera: true }).at(-1), 'gpx');
  assert.deepEqual(rerunArgs('camera'), { resume: true, from_step: 'camera' });
});
