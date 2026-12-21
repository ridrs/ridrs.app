// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  type ActivityState,
  exportFitState,
  type PhysicsState,
  type RideSummary,
  type RideWorld,
  rideSummaryState,
} from '@ridrs/contracts';
import { buildActivity } from '@ridrs/fit';
import {
  buildTrack,
  continuousVideo,
  gradientAt,
  type Playback,
  readPlayback,
  routeVideoTimeAt,
  skippableGaps,
  type Track,
  WorldPublisher,
} from '@ridrs/ride';
import { skipRoad } from '../../plugins/activity-session/index.ts';
import type { RidrsWorld } from '../support/world.ts';
import { deliver } from './devices-and-metrics.steps.ts';
import { decodeFit } from './fit.steps.ts';
import { currentSessionId } from './physics.steps.ts';
import { lastRecording, memoryFile, settleRecording } from './recording.steps.ts';

const id = 'V2Gexample1';
const revision = 'a'.repeat(64);
const example: Playback = {
  format: 'ridrs-video-playback',
  version: 1,
  video_id: id,
  length_m: 500,
  segments: [
    {
      kind: 'video',
      from_m: 0,
      to_m: 60,
      anchors: [
        [0, 5],
        [60, 15],
      ],
    },
    { kind: 'road', from_m: 60, to_m: 110, reason: 'cut' },
    {
      kind: 'video',
      from_m: 110,
      to_m: 500,
      anchors: [
        [110, 20],
        [500, 80],
      ],
    },
  ],
};
Then('the downloaded clock keeps a confirmed short gap and rejects mixed revisions', () => {
  const text = JSON.stringify(example);
  assert.throws(() => readPlayback(text, id, 510));
  assert.throws(() => readPlayback(text, 'XXXXXXXXXXX', 500));
  assert.throws(() => readPlayback(text.replace('"from_m":110', '"from_m":111'), id, 500));
  const p = readPlayback(text, id, 500);
  assert.deepEqual(skippableGaps(p), []);
  const v = continuousVideo(p, { from: 0, to: 500, videoFrom: 0, videoTo: 80 });
  assert.equal(routeVideoTimeAt(v, 60), undefined);
  assert.equal(routeVideoTimeAt(v, 109.99), undefined);
  assert.equal(routeVideoTimeAt(v, 110), 20);
});
Then('skipping on a two kilometre route credits only the ridden distance', () => {
  const world: RideWorld = {
    landscape: 'ui-world-route/landscape',
    route: id,
    road: { revision, gaps: [[1200, 1800]] },
  };
  for (const [odometer, expected] of [
    [1200, 1400],
    [1350, 1550],
  ] as const) {
    const result = skipRoad(world, odometer, 1800);
    assert.ok(result?.road?.jump);
    assert.equal(2000 - result.road.jump.skipped, expected);
    assert.equal(skipRoad(result, odometer, 1800), undefined);
  }
  assert.equal(skipRoad(world, 1199, 1800), undefined);
  assert.equal(skipRoad(world, 1300, 1801), undefined);
  const joined = {
    ...world,
    entry: 1100,
    road: { revision, gaps: [[1200, 1800] as [number, number]], joinedAt: 5000 },
  };
  assert.equal(skipRoad(joined, 5100, 1800)?.road?.jump?.skipped, 600);
});

Given('the road sensor and ride summary run with that host', function (this: RidrsWorld) {
  this.realPluginIds.push('world-driver-ui', 'ride-summary');
});
const send = (w: RidrsWorld, type: string, payload: unknown) =>
  w.ensureHost().publishEvent('ui-bridge', w.getEventDefinition(type), payload);
Given(
  'a recorded road ride is {string} the missing footage',
  async function (this: RidrsWorld, place: string) {
    const entry = place === 'before' ? 0 : place === 'after riding' ? 1800 : 1200;
    const world: RideWorld = {
      landscape: 'ui-world-route/landscape',
      route: id,
      entry,
      road: { revision, gaps: [[1200, 1800]] },
    };
    send(this, 'activity.start-requested', { world });
    await this.settle();
    const device = [{ kind: 'power' as const, device: 'trainer-1', value: 200, everyMs: 250 }];
    await deliver(this, 'test-device', device, 10, false);
    if (place === 'after skipping') {
      const skip = {
        sessionId: currentSessionId(this),
        revision,
        route: id,
        to: 1800,
        gradients: Array(21).fill(0.03),
      };
      send(this, 'activity.world-requested', { skip });
      await this.settle();
      const last = this.hostObserved.findLast((e) => e.type === 'world.terrain-preview');
      assert.ok(last);
      send(this, 'ui.terrain-observed', {
        revision: 40,
        originDistance: 0,
        spacing: 1,
        samples: [{ gradient: -0.04 }, { gradient: -0.04 }],
      });
      await this.settle();
      assert.equal(
        this.hostObserved.findLast((e) => e.type === 'world.terrain-preview'),
        last,
      );
    }
    await deliver(this, 'test-device', device, 20, true);
  },
);
Then(
  'its pinned road position is {string} the missing footage',
  function (this: RidrsWorld, place: string) {
    const state = this.hostObserved.findLast((e) => e.type === 'activity.state-changed')
      ?.payload as ActivityState;
    assert.ok(state.state === 'paused' && state.world?.road?.revision === revision);
    const jump = state.world.road.jump;
    const sample = this.hostObserved.findLast((e) => e.type === 'physics.state');
    assert.ok(sample);
    const odometer = (sample.payload as PhysicsState).distance;
    const pos = odometer + (jump ? jump.to - jump.odometer : (state.world.entry ?? 0));
    assert.equal(jump?.count ?? 0, place === 'after skipping' ? 1 : 0);
    assert.ok(
      place === 'before'
        ? pos < 1200
        : place === 'inside'
          ? pos >= 1200 && pos < 1800
          : pos >= 1800,
    );
  },
);
const unfilmed = new WeakMap<RidrsWorld, [number, number]>();
export async function rideCut(
  w: RidrsWorld,
  action: string,
  track: Track,
  clock: Playback,
  world: RideWorld,
) {
  const gap = clock.segments.find((p) => p.kind === 'road');
  assert.ok(gap && world.road && world.route);
  const v =
    action === 'nofilm'
      ? undefined
      : continuousVideo(clock, { from: 0, to: clock.length_m, videoFrom: 0, videoTo: 1e6 });
  const initial = world.entry ?? 0;
  unfilmed.set(w, [gap.from_m - initial, gap.to_m - initial]);
  let jump = 0,
    offset = initial,
    traversed = false,
    first = -1,
    last = -1,
    acted = false;
  const publisher = new WorldPublisher(track, {
    terrain: (terrain) => send(w, 'ui.terrain-observed', { ...terrain, jump }),
    position: (position) => send(w, 'ui.position-observed', { ...position, jump }),
  });
  const transition = async (type: string, payload: unknown = {}) => {
    send(w, type, payload);
    await w.settle();
    const state = w.hostObserved.findLast((e) => e.type === 'activity.state-changed')
      ?.payload as ActivityState;
    publisher.rideState(state);
    return state;
  };
  await transition('activity.start-requested', { world });
  publisher.mount(-offset, 0);
  const sessionId = currentSessionId(w);
  const distances: number[] = [];
  for (let step = 0; step < 400; step++) {
    await deliver(
      w,
      'test-device',
      [
        { kind: 'power', device: 'trainer-1', value: 180, everyMs: 250 },
        { kind: 'cadence', device: 'trainer-1', value: 82, everyMs: 250 },
        { kind: 'heart-rate', device: 'hrm-1', value: 142, everyMs: 500 },
      ],
      0.5,
      step > 0,
    );
    const s = w.hostObserved.findLast((e) => e.type === 'physics.state')?.payload as PhysicsState;
    assert.ok(s);
    const distance = s.distance;
    distances.push(distance);
    const road = distance + offset;
    publisher.frame({ sessionId, status: 'available', distance });
    await w.settle();
    if (road >= gap.from_m && road < gap.to_m) {
      if (first < 0) first = step;
      if (v) assert.equal(routeVideoTimeAt(v, road), undefined);
      if (!acted) {
        acted = true;
        const skip = {
          sessionId,
          route: world.route,
          revision: world.road.revision,
          to: gap.to_m,
          gradients: Array.from({ length: 21 }, (_, i) => gradientAt(track, gap.to_m + i)),
        };
        if (action === 'pause') {
          await transition('activity.pause-requested');
          const held = await transition('activity.world-requested', { skip });
          assert.ok(held.state === 'paused' && !held.world?.road?.jump);
          await w.fakeClock?.tickAsync(3000);
          w.lastDeliveries.clear();
          await transition('activity.resume-requested');
        }
        if (action === 'skip') {
          const state = await transition('activity.world-requested', { skip });
          assert.ok(state.state === 'running' && state.world?.road?.jump);
          const j = state.world.road.jump;
          assert.equal(j.odometer, distance);
          offset = j.to - j.odometer;
          jump = j.count;
          const again = await transition('activity.world-requested', { skip });
          assert.ok(again.state === 'running' && again.world?.road?.jump?.count === 1);
          publisher.mount(-offset, distance);
        }
      }
    } else if (road >= gap.to_m && !traversed) {
      traversed = true;
      last = step;
      if (v) assert.ok(routeVideoTimeAt(v, road) !== undefined);
    }
    if (road > gap.to_m + 75 && step % 2 === 1) break;
  }
  assert.ok(traversed && acted);
  await transition('activity.finish-requested');
  await settleRecording(w);
  return { distances, first, last };
}
When(
  'I ride across the Scenic cut with option {string}',
  async function (this: RidrsWorld, action: string) {
    const track = buildTrack(
      Array.from({ length: 501 }, (_, n) => ({
        latitude: 45 + n / 111195,
        longitude: 7,
        elevation: 40 - n * 0.02,
        time: 0,
      })),
    );
    await rideCut(this, action, track, example, {
      landscape: 'ui-world-route/landscape',
      route: id,
      road: { revision, gaps: skippableGaps(example, 0) },
    });
  },
);

Then(
  'the recorded road and exported FIT agree for {string}',
  async function (this: RidrsWorld, action: string) {
    const recording = await lastRecording(this);
    const model = buildActivity(recording);
    const saved = this.stateValues<{ file: string }>(exportFitState.id).at(-1);
    assert.ok(saved);
    const fit = decodeFit(memoryFile(this, saved.file));
    const summary = this.stateValues<RideSummary>(rideSummaryState.id).at(-1);
    assert.ok(summary?.distance);
    assert.equal(summary.jumps ?? 0, action === 'skip' ? 1 : 0);
    assert.equal(fit.recordMesgs?.length, model.records.length);
    assert.equal(model.pauses.length, action === 'pause' ? 1 : 0);
    for (const name of ['sessionMesgs', 'lapMesgs']) {
      const message = fit[name]?.[0];
      assert.ok(message);
      assert.ok(Math.abs(Number(message.totalDistance) - summary.distance) < 0.01);
      assert.equal(Number(message.totalTimerTime), model.summary.totalTimerMs / 1000);
    }
    const records = fit.recordMesgs ?? [];
    const bounds = unfilmed.get(this);
    assert.ok(bounds);
    assert.equal(fit.sessionMesgs?.[0]?.sport, 'cycling');
    assert.equal(fit.sessionMesgs?.[0]?.subSport, 'virtualActivity');
    assert.equal(fit.eventMesgs?.length, action === 'pause' ? 4 : 2);
    if (action === 'skip')
      assert.ok(
        records.every(
          (r) =>
            r.positionLat === undefined && r.positionLong === undefined && r.altitude === undefined,
        ),
      );
    else
      assert.ok(
        records
          .filter((r) => Number(r.distance) > bounds[0] && Number(r.distance) < bounds[1])
          .some((r) => r.positionLat !== undefined && r.altitude !== undefined),
      );
  },
);
