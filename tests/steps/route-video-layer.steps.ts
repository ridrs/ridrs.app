// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  buildTrack,
  projectVideoOnRoute,
  routeVideoTimeAt,
  type Track,
  type VideoPoint,
} from '@ridrs/ride';
import {
  indexSource,
  type RangeReader,
  type SampleBatch,
  type Timetable,
  timetableAt,
  type VideoIndex,
  type VideoRoute,
  type VideoSource,
  type VideoViewStatus,
} from '@ridrs/video-playback';
import {
  type RouteLayerOutput,
  RouteVideoLayer,
} from '../../plugins/ui-world-route/client/route-layer.ts';
import {
  type PlacedVideo,
  type RouteStretch,
  shownAt,
  type VideoWindow,
  windowsOf,
} from '../../plugins/ui-world-route/client/route-videos.ts';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The route world's side of the native video layer (ADR 0158), headless. The rider rides a route
 * 3 km due north at a steady speed; every frame of a 120 Hz display the route world asks the layer
 * where the video at the rider's distance is shown, and every 50 ms, with a physics batch, it
 * computes a timetable 150 ms ahead. The layer is a port that records what it was sent and, like
 * the app's plugin, reports `idle` once it is closed.
 */

/** m along the meridian per degree of latitude, as the haversine distance has it. */
const PER_DEGREE = 111_195;
const DISPLAY_MS = 1000 / 120;
const BATCH_MS = 50;
const AHEAD_MS = 150;
const FPS = 10;
const KEYFRAME_EVERY = 2;

type Sent =
  | { readonly kind: 'open'; readonly video: string; readonly at: number }
  | { readonly kind: 'close'; readonly at: number }
  | { readonly kind: 'samples'; readonly times: readonly number[] }
  | { readonly kind: 'flush' }
  | { readonly kind: 'timetable'; readonly at: number; readonly table: Timetable };

interface Frame {
  readonly time: number;
  readonly distance: number;
  /** The video whose piece is at the distance; none where the road is. */
  readonly video: string | undefined;
  readonly output: RouteLayerOutput;
}

interface Scenario {
  readonly track: Track;
  readonly videos: Map<string, { points: VideoPoint[]; stretch: RouteStretch; seconds: number }>;
  /** The reader of each piece, as the route world opens one per piece, and its video. */
  readonly readers: Map<string, { video: string; source: VideoSource }>;
  windows?: VideoWindow[];
  layer?: RouteVideoLayer;
  view?: VideoViewStatus;
  time: number;
  frames: Frame[];
  sent: Sent[];
  failures: string[];
}

const scenarios = new WeakMap<RidrsWorld, Scenario>();

function scenario(world: RidrsWorld): Scenario {
  const found = scenarios.get(world);
  assert.ok(found, 'Expected a route');
  return found;
}

const north = (metres: number) => 46.5 + metres / PER_DEGREE;

/** A video of `seconds` s at 10 frames per second with a keyframe every 2 s. */
function videoSource(seconds: number): VideoSource {
  const frames = seconds * FPS;
  const index: VideoIndex = {
    codec: 'test',
    width: 64,
    height: 48,
    offsets: Float64Array.from({ length: frames }, (_, i) => i * 100),
    sizes: Uint32Array.from({ length: frames }, () => 100),
    times: Float64Array.from({ length: frames }, (_, i) => i / FPS),
    keyframes: Uint8Array.from({ length: frames }, (_, i) =>
      i % (KEYFRAME_EVERY * FPS) === 0 ? 1 : 0,
    ),
  };
  const read: RangeReader = async (_offset, length) => new Uint8Array(length);
  return indexSource(index, read);
}

/** A video filmed along the route from `start` m at `speed` m/s, a point a second. */
const filmed = (start: number, speed: number, seconds: number): VideoPoint[] =>
  Array.from({ length: seconds + 1 }, (_, t) => ({
    latitude: north(start + speed * t),
    longitude: 10,
    time: t,
  }));

function addVideo(
  s: Scenario,
  name: string,
  stretch: Omit<RouteStretch, 'offer'>,
  points: VideoPoint[],
): void {
  const seconds = Math.ceil(points.at(-1)?.time ?? 0) + 10;
  s.videos.set(name, { points, stretch: { ...stretch, offer: name }, seconds });
  s.windows = undefined;
}

function windows(s: Scenario): VideoWindow[] {
  s.windows ??= windowsOf(
    [...s.videos.values()].map(
      ({ points, stretch }): PlacedVideo => ({
        stretch,
        video: { id: stretch.offer } as VideoRoute,
        onRoute: projectVideoOnRoute(s.track, points, stretch),
      }),
    ),
  );
  return s.windows;
}

Given(
  'a route {int} km due north with the video {string} from {int} m to {int} m, seconds {int} to {int}, filmed from {int} m on at {int} m\\/s',
  function (
    this: RidrsWorld,
    km: number,
    name: string,
    from: number,
    to: number,
    videoFrom: number,
    videoTo: number,
    start: number,
    speed: number,
  ) {
    const track = buildTrack(
      Array.from({ length: km * 100 + 1 }, (_, i) => ({
        latitude: north(i * 10),
        longitude: 10,
        elevation: 1000,
        time: 0,
      })),
    );
    const s: Scenario = {
      track,
      videos: new Map(),
      readers: new Map(),
      time: 1000,
      frames: [],
      sent: [],
      failures: [],
    };
    scenarios.set(this, s);
    addVideo(
      s,
      name,
      { from, to, videoFrom, videoTo },
      filmed(start, speed, Math.ceil(videoTo + 30)),
    );
  },
);

Given(
  'the video {string} cuts from {int} m to {int} m after its second {int}',
  function (this: RidrsWorld, name: string, from: number, to: number, second: number) {
    const s = scenario(this);
    const video = s.videos.get(name);
    assert.ok(video, `No video "${name}"`);
    const [first] = video.points;
    const speed = (north(from) - (first?.latitude ?? 0)) / second;
    const points = video.points.map((point) =>
      point.time <= second
        ? point
        : { ...point, latitude: north(to) + speed * (point.time - second - 1) },
    );
    addVideo(s, name, video.stretch, points);
  },
);

Given(
  'the video {string} from {int} m to {int} m, seconds {int} to {int}, filmed from {int} m on at {int} m\\/s',
  function (
    this: RidrsWorld,
    name: string,
    from: number,
    to: number,
    videoFrom: number,
    videoTo: number,
    start: number,
    speed: number,
  ) {
    addVideo(
      scenario(this),
      name,
      { from, to, videoFrom, videoTo },
      filmed(start, speed, Math.ceil(videoTo + 30)),
    );
  },
);

/** The reader of a piece, opened the first time it is asked for. */
function readerOf(s: Scenario, window: VideoWindow): VideoSource | undefined {
  const video = window.placed.stretch.offer;
  const seconds = s.videos.get(video)?.seconds;
  if (seconds === undefined) return undefined;
  let reader = s.readers.get(window.key);
  if (!reader) {
    reader = { video, source: videoSource(seconds) };
    s.readers.set(window.key, reader);
  }
  return reader.source;
}

/** The route world's layer, made with the first ride as the route world makes it when it mounts. */
function layer(s: Scenario): RouteVideoLayer {
  if (!s.layer) {
    const port = {
      open: async (source: VideoSource) => {
        const video =
          [...s.readers.values()].find((reader) => reader.source === source)?.video ?? '?';
        s.sent.push({ kind: 'open', video, at: s.time });
      },
      samples: async (batch: SampleBatch) => {
        s.sent.push({ kind: 'samples', times: [...batch.times] });
      },
      flush: async () => {
        s.sent.push({ kind: 'flush' });
      },
      timetable: async (table: Timetable) => {
        s.sent.push({ kind: 'timetable', at: s.time, table });
      },
      close: async () => {
        s.sent.push({ kind: 'close', at: s.time });
        s.layer?.view({ status: 'idle' });
      },
    };
    s.layer = new RouteVideoLayer(port, (reason) => s.failures.push(reason));
    s.layer.view(s.view);
  }
  return s.layer;
}

Given('the app offers no native video layer', function (this: RidrsWorld) {
  scenario(this).view = undefined;
});

Given('the app offers the native video layer', function (this: RidrsWorld) {
  scenario(this).view = { status: 'idle' };
});

When(
  'the rider rides from {int} m to {int} m at {int} km\\/h',
  async function (this: RidrsWorld, from: number, to: number, kmh: number) {
    const s = scenario(this);
    const routeLayer = layer(s);
    const speed = kmh / 3.6;
    const start = s.time;
    const distanceAt = (time: number) => from + (speed * (time - start)) / 1000;
    const end = start + ((to - from) / speed) * 1000;
    const placed = windows(s);
    const sourceOf = (window: VideoWindow) => readerOf(s, window);
    let batch = start;
    for (let time = start; time < end; time += DISPLAY_MS) {
      s.time = time;
      const distance = distanceAt(time);
      const output = routeLayer.frame(placed, distance, speed, time, sourceOf);
      const now = shownAt(placed, distance);
      s.frames.push({
        time,
        distance,
        video: now.showing === 'video' ? now.window.placed.stretch.offer : undefined,
        output,
      });
      if (time >= batch) {
        batch += BATCH_MS;
        routeLayer.timetable(distanceAt, time, time + AHEAD_MS);
      }
      await routeLayer.settled();
    }
    s.time = end;
  },
);

When('the native layer reports that it shows the video', function (this: RidrsWorld) {
  layer(scenario(this)).view({ status: 'shown', frames: 1 });
});

When('the native layer fails with {string}', function (this: RidrsWorld, reason: string) {
  layer(scenario(this)).view({ status: 'failed', reason });
});

/** The first frame at or beyond `distance` m. */
function frameAt(s: Scenario, distance: number): Frame {
  const frame = s.frames.find((f) => f.distance >= distance);
  assert.ok(frame, `The rider did not get to ${distance} m`);
  return frame;
}

const opened = (s: Scenario) =>
  s.sent.flatMap((sent) => (sent.kind === 'open' ? [sent.video] : []));
const closes = (s: Scenario) => s.sent.flatMap((sent) => (sent.kind === 'close' ? [sent] : []));

Then('the layer was never opened', function (this: RidrsWorld) {
  assert.deepEqual(opened(scenario(this)), []);
});

Then('the layer was opened once, with {string}', function (this: RidrsWorld, video: string) {
  assert.deepEqual(opened(scenario(this)), [video]);
});

Then(
  'the layer was opened twice, with {string} and then {string}',
  function (this: RidrsWorld, first: string, then: string) {
    assert.deepEqual(opened(scenario(this)), [first, then]);
  },
);

Then('the layer was closed once', function (this: RidrsWorld) {
  assert.equal(closes(scenario(this)).length, 1);
});

Then(
  'the layer was closed once, after the road was back for {float} s',
  function (this: RidrsWorld, seconds: number) {
    const s = scenario(this);
    const [closed, ...more] = closes(s);
    assert.ok(closed, 'The layer was not closed');
    assert.equal(more.length, 0, 'The layer was closed more than once');
    const back = s.frames.find(
      (f, i) => i > 0 && f.video === undefined && s.frames[i - 1]?.video !== undefined,
    );
    assert.ok(back, 'The road did not come back');
    const after = closed.at - back.time;
    assert.ok(
      after >= seconds * 1000 && after <= seconds * 1000 + 2 * DISPLAY_MS,
      `The layer was closed ${after.toFixed(0)} ms after the road was back`,
    );
  },
);

Then(
  'it got the samples from {int} s on, each once, in decoding order',
  function (this: RidrsWorld, from: number) {
    const times = scenario(this).sent.flatMap((sent) =>
      sent.kind === 'samples' ? sent.times : [],
    );
    assert.ok(times.length > 0, 'No samples were sent');
    assert.ok(Math.abs((times[0] ?? 0) - from) < 1e-9, `The first sample sent is at ${times[0]} s`);
    for (let i = 1; i < times.length; i += 1) {
      const gap = (times[i] ?? 0) - (times[i - 1] ?? 0);
      assert.ok(Math.abs(gap - 1 / FPS) < 1e-9, `After ${times[i - 1]} s came ${times[i]} s`);
    }
  },
);

const timetables = (s: Scenario) =>
  s.sent.flatMap((sent) => (sent.kind === 'timetable' ? [sent] : []));

Then(
  'the layer was flushed once, and after the flush it got the samples from {int} s on',
  function (this: RidrsWorld, from: number) {
    const sent = scenario(this).sent;
    const flushes = sent.flatMap((each, i) => (each.kind === 'flush' ? [i] : []));
    assert.equal(flushes.length, 1, `The layer was flushed ${flushes.length} times`);
    const after = sent
      .slice((flushes[0] ?? 0) + 1)
      .flatMap((each) => (each.kind === 'samples' ? each.times : []));
    assert.ok(
      Math.abs((after[0] ?? Number.NaN) - from) < 1e-9,
      `After the flush the first sample sent is at ${after[0]} s`,
    );
  },
);

Then('every timetable gives {int} s', function (this: RidrsWorld, second: number) {
  const tables = timetables(scenario(this));
  assert.ok(tables.length > 0, 'No timetable was sent');
  for (const { at, table } of tables) {
    for (const time of [table.segments[0]?.from ?? at, table.to]) {
      assert.ok(
        Math.abs(timetableAt(table, time) - second) < 0.01,
        `The timetable from ${at.toFixed(0)} ms gives ${timetableAt(table, time)} s`,
      );
    }
  }
});

Then(
  'every timetable from {int} m on gives {int} s',
  function (this: RidrsWorld, distance: number, second: number) {
    const s = scenario(this);
    const from = frameAt(s, distance).time;
    const tables = timetables(s).filter(({ at }) => at >= from);
    assert.ok(tables.length > 0, `No timetable was sent from ${distance} m on`);
    for (const { at, table } of tables) {
      assert.ok(
        Math.abs(timetableAt(table, table.to) - second) < 0.05,
        `The timetable from ${at.toFixed(0)} ms gives ${timetableAt(table, table.to)} s`,
      );
    }
  },
);

Then(
  'at every display time the timetables give the second of {string} at the distance, within 2 ms',
  function (this: RidrsWorld, name: string) {
    const s = scenario(this);
    const video = windows(s).find((window) => window.placed.stretch.offer === name);
    assert.ok(video, `No video "${name}"`);
    const tables = timetables(s);
    let compared = 0;
    for (const { time, distance } of s.frames) {
      const current = tables.filter(({ at }) => at <= time).at(-1);
      if (!current) continue;
      const given = timetableAt(current.table, time);
      const wanted: number = routeVideoTimeAt(video.placed.onRoute, distance) ?? Number.NaN;
      assert.ok(
        Math.abs(given - wanted) <= 0.002,
        `At ${distance.toFixed(1)} m the timetable gives ${given.toFixed(4)} s, the video ${wanted.toFixed(4)} s`,
      );
      compared += 1;
    }
    assert.ok(
      compared > s.frames.length * 0.9,
      `Only ${compared} of ${s.frames.length} frames compared`,
    );
  },
);

Then('at {int} m the road shows', function (this: RidrsWorld, distance: number) {
  const frame = frameAt(scenario(this), distance);
  assert.equal(frame.video, undefined, `At ${distance} m the route has the video "${frame.video}"`);
  assert.deepEqual(frame.output, { layer: false, canvas: false });
});

Then(
  'at {int} m the canvas draws the video {string}',
  function (this: RidrsWorld, distance: number, name: string) {
    const frame = frameAt(scenario(this), distance);
    assert.equal(frame.video, name);
    assert.deepEqual(frame.output, { layer: false, canvas: true });
  },
);

Then(
  'at {int} m the layer shows the video {string}',
  function (this: RidrsWorld, distance: number, name: string) {
    const frame = frameAt(scenario(this), distance);
    assert.equal(frame.video, name);
    assert.equal(frame.output.layer, true, `At ${distance} m the layer does not show "${name}"`);
  },
);

Then('at {int} m the canvas draws nothing', function (this: RidrsWorld, distance: number) {
  assert.equal(frameAt(scenario(this), distance).output.canvas, false);
});

Then(
  'at {int} m the layer shows the video {string} and the canvas draws it too',
  function (this: RidrsWorld, distance: number, name: string) {
    const frame = frameAt(scenario(this), distance);
    assert.equal(frame.video, name);
    assert.deepEqual(frame.output, { layer: true, canvas: true });
  },
);

Then(
  'the route world told that the native layer failed with {string}',
  function (this: RidrsWorld, reason: string) {
    assert.deepEqual(scenario(this).failures, [reason]);
  },
);

When(
  'the rider changes route during the native open of {string}',
  async function (this: RidrsWorld, name: string) {
    const s = scenario(this);
    const placed = windows(s);
    const sourceOf = (window: VideoWindow) => readerOf(s, window);
    let finish = () => {};
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const old = new RouteVideoLayer(
      {
        open: async () => {
          s.sent.push({ kind: 'open', video: name, at: s.time });
          await pending;
        },
        samples: async () => {},
        flush: async () => {},
        timetable: async () => {},
        close: async () => {
          s.sent.push({ kind: 'close', at: s.time });
        },
      },
      (reason) => s.failures.push(reason),
    );
    old.view(s.view);
    old.frame(placed, 1300, 10, s.time, sourceOf);
    await Promise.resolve();
    old.dispose();
    const next = layer(s);
    next.frame(placed, 1300, 10, s.time, sourceOf);
    await next.settled();
    finish();
    await old.settled();
  },
);

Then('the old route releases the window before the next video opens', function (this: RidrsWorld) {
  const calls = scenario(this).sent.filter(({ kind }) => kind === 'open' || kind === 'close');
  assert.deepEqual(
    calls.map(({ kind }) => kind),
    ['open', 'close', 'open'],
  );
});

Then("the old open cannot close the next route's video", function (this: RidrsWorld) {
  const s = scenario(this);
  assert.ok(layer(s).open);
  assert.equal(closes(s).length, 1);
  assert.deepEqual(s.failures, []);
  layer(s).dispose();
});
