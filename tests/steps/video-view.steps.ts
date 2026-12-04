// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { EventEnvelope, PhysicsSample, PhysicsStateBatch } from '@ridrs/contracts';
import { createPhysicsPresentation, PRESENTATION_DEFAULTS } from '@ridrs/presentation';
import type { UiContext } from '@ridrs/ui-sdk';
import type { TrackPoint } from '../../plugins/ui-world-video/client/library.ts';
import {
  NativeVideoFeed,
  type SampleBatch,
} from '../../plugins/ui-world-video/client/native-feed.ts';
import {
  buildVideoTime,
  VideoClock,
  type VideoTime,
} from '../../plugins/ui-world-video/client/playback.ts';
import {
  buildTimetable,
  type Timetable,
  timetableAt,
} from '../../plugins/ui-world-video/client/timetable.ts';
import { buildTrack } from '../../plugins/ui-world-video/client/track.ts';
import type { RangeReader, VideoIndex } from '../../plugins/ui-world-video/client/video-index.ts';
import {
  VideoOutput,
  type VideoViewStatus,
} from '../../plugins/ui-world-video/client/video-output.ts';
import { indexSource } from '../../plugins/ui-world-video/client/video-source.ts';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The video world's side of the native video layer (ADR 0144), headless. A rider rides a
 * synthetic track at the physics' 10 ms steps, in batches of five; the video world's
 * presentation and clock answer every display frame of a 120 Hz display as for the canvas, and
 * on every batch the video world computes a timetable for the layer. The layer itself is a port
 * that records what it was sent.
 */

/** m along the meridian per degree of latitude, as the haversine distance has it near 45° N. */
const METRES_PER_DEGREE = 111_195;
const kmh = (speed: number) => speed / 3.6;
const STEP_MS = 10;
const BATCH = 5;
const DISPLAY_MS = 1000 / 120;
/** The page clock's time of the ride's step 0. */
const START = 1000;
/** Video seconds the timetable may differ from the canvas. */
const TOLERANCE = 0.002;

interface Issued {
  /** When the batch arrived and the timetable was computed (ms). */
  readonly at: number;
  /** The newest sample's time (ms). */
  readonly newest: number;
  readonly table: Timetable;
}

interface Scenario {
  table?: VideoTime;
  offset: number;
  /** The canvas's video time at every display frame. */
  canvas: { time: number; video: number }[];
  issued: Issued[];
  // The feed
  feed?: NativeVideoFeed;
  sent: ({ kind: 'samples'; times: number[] } | { kind: 'flush' })[];
  /** The most video ahead of the shown time while the video was shown (s). */
  mostAhead: number;
  // The output
  view?: VideoViewStatus;
  output?: VideoOutput;
  failures: string[];
}

const scenarios = new WeakMap<RidrsWorld, Scenario>();

function scenario(world: RidrsWorld): Scenario {
  let found = scenarios.get(world);
  if (!found) {
    found = { offset: 0, canvas: [], issued: [], sent: [], mostAhead: 0, failures: [] };
    scenarios.set(world, found);
  }
  return found;
}

Given('a route video filmed at {int} km\\/h', function (this: RidrsWorld, speed: number) {
  const points: TrackPoint[] = Array.from({ length: 601 }, (_, t) => ({
    latitude: 45 + (t * kmh(speed)) / METRES_PER_DEGREE,
    longitude: 5,
    elevation: 100,
    time: t,
  }));
  scenario(this).table = buildVideoTime(buildTrack(points));
});

Given('the route starts {int} s into its video', function (this: RidrsWorld, offset: number) {
  scenario(this).offset = offset;
});

/** Rides `seconds` at `speedAt` (m/s over s since the start), as the video world sees it. */
function ride(s: Scenario, seconds: number, speedAt: (time: number) => number): void {
  assert.ok(s.table, 'Expected a route video');
  const handlers: ((envelope: EventEnvelope<PhysicsStateBatch>) => void)[] = [];
  const events = {
    subscribe: (_def: unknown, handler: (envelope: EventEnvelope<PhysicsStateBatch>) => void) => {
      handlers.push(handler);
      return () => undefined;
    },
    publish: () => undefined,
  } as unknown as UiContext['events'];
  const presentation = createPhysicsPresentation(events);
  const clock = new VideoClock(s.table, s.offset);
  const distanceAt = (time: number) => {
    const shown = presentation.at(time);
    return shown.status === 'available' ? shown.distance : undefined;
  };
  const steps = Math.round((seconds * 1000) / STEP_MS);
  let distance = 0;
  let pending: PhysicsSample[] = [];
  let frame = START;
  for (let step = 0; step <= steps; step += 1) {
    const at = START + step * STEP_MS;
    // The display frames up to this step, as the canvas shows them.
    while (frame < at) {
      s.canvas.push({ time: frame, video: clock.at(frame, distanceAt(frame)) });
      frame += DISPLAY_MS;
    }
    const speed = speedAt((step * STEP_MS) / 1000);
    if (step > 0) {
      distance += (speed * STEP_MS) / 1000;
    }
    pending.push({ step, at, speed, distance, acceleration: 0, gradient: 0 });
    if (pending.length === BATCH) {
      const batch: PhysicsStateBatch = { sessionId: 'ride', samples: pending };
      pending = [];
      for (const handler of handlers) {
        handler({ payload: batch } as EventEnvelope<PhysicsStateBatch>);
      }
      const newest = at;
      const table = buildTimetable(
        (time) => clock.peek(time, distanceAt(time)),
        at,
        newest + PRESENTATION_DEFAULTS.renderDelayMs,
        STEP_MS,
      );
      s.issued.push({ at, newest, table });
    }
  }
}

When(
  'the rider rides at {int} km\\/h for {int} s',
  function (this: RidrsWorld, speed: number, seconds: number) {
    ride(scenario(this), seconds, () => kmh(speed));
  },
);

When(
  'the rider speeds up from {int} km\\/h to {int} km\\/h over {int} s',
  function (this: RidrsWorld, from: number, to: number, seconds: number) {
    ride(scenario(this), seconds, (time) => kmh(from + ((to - from) * time) / seconds));
  },
);

When('the rider waits at the start for {int} s', function (this: RidrsWorld, seconds: number) {
  ride(scenario(this), seconds, () => 0);
});

Then(
  'at every display time the timetables give the video time the canvas shows, within 2 ms',
  function (this: RidrsWorld) {
    const s = scenario(this);
    const first = s.issued[0];
    assert.ok(first, 'No timetable was computed');
    let compared = 0;
    for (const { time, video } of s.canvas) {
      // The layer uses the newest timetable it had at that time.
      const current = s.issued.filter(({ at }) => at <= time).at(-1);
      if (!current) {
        continue;
      }
      assert.ok(
        time <= current.table.to,
        `The timetable from ${current.at} ms ends before ${time} ms`,
      );
      const given = timetableAt(current.table, time);
      assert.ok(
        Math.abs(given - video) <= TOLERANCE,
        `At ${time.toFixed(1)} ms the timetable gives ${given.toFixed(4)} s, the canvas ${video.toFixed(4)} s`,
      );
      compared += 1;
    }
    assert.ok(
      compared > s.canvas.length * 0.9,
      `Only ${compared} of ${s.canvas.length} frames compared`,
    );
  },
);

/** The timetables that start once the ride's first state is presented. */
const presented = (s: Scenario) =>
  s.issued.filter(({ at }) => at >= START + PRESENTATION_DEFAULTS.renderDelayMs);

Then(
  'every timetable from {int} ms into the ride on has one segment',
  function (this: RidrsWorld, _delay: number) {
    const issued = presented(scenario(this));
    assert.ok(issued.length > 0, 'No timetable was computed');
    for (const { at, table } of issued) {
      assert.equal(
        table.segments.length,
        1,
        `The timetable from ${at} ms has ${table.segments.length} segments`,
      );
    }
  },
);

Then('its rate is {float}', function (this: RidrsWorld, rate: number) {
  for (const { at, table } of presented(scenario(this))) {
    for (const segment of table.segments) {
      assert.ok(
        Math.abs(segment.rate - rate) < 1e-3,
        `The timetable from ${at} ms has the rate ${segment.rate}`,
      );
    }
  }
});

Then(
  'every timetable from {int} ms into the ride on plays the video at the rate {int}',
  function (this: RidrsWorld, _delay: number, rate: number) {
    const issued = presented(scenario(this));
    assert.ok(issued.length > 0, 'No timetable was computed');
    for (const { at, table } of issued) {
      for (const segment of table.segments) {
        assert.ok(
          Math.abs(segment.rate - rate) < 1e-3,
          `The timetable from ${at} ms has the rate ${segment.rate}`,
        );
      }
    }
  },
);

Then(
  'every timetable ends {int} ms after its newest sample',
  function (this: RidrsWorld, after: number) {
    const issued = scenario(this).issued;
    assert.ok(issued.length > 0, 'No timetable was computed');
    for (const { newest, table } of issued) {
      assert.equal(table.to, newest + after);
    }
  },
);

Then(
  "{int} ms after the last timetable's end it gives the video time at its end",
  function (this: RidrsWorld, after: number) {
    const last = scenario(this).issued.at(-1);
    assert.ok(last, 'No timetable was computed');
    const end = timetableAt(last.table, last.table.to);
    assert.ok(end > 0, 'The video did not move');
    assert.equal(timetableAt(last.table, last.table.to + after), end);
  },
);

// --- Feeding the layer ---------------------------------------------------------------------------

const FEED_FPS = 60;

Given(
  'a {int} s video at {int} frames per second with a keyframe every {int} s',
  function (this: RidrsWorld, seconds: number, fps: number, every: number) {
    const frames = seconds * fps;
    const index: VideoIndex = {
      codec: 'test',
      width: 64,
      height: 48,
      offsets: Float64Array.from({ length: frames }, (_, i) => 1000 + i * 100),
      sizes: Uint32Array.from({ length: frames }, () => 100),
      times: Float64Array.from({ length: frames }, (_, i) => i / fps),
      keyframes: Uint8Array.from({ length: frames }, (_, i) => (i % (every * fps) === 0 ? 1 : 0)),
    };
    const read: RangeReader = async (_offset, length) => new Uint8Array(length);
    const s = scenario(this);
    s.feed = new NativeVideoFeed(indexSource(index, read), {
      samples: (batch: SampleBatch) => s.sent.push({ kind: 'samples', times: [...batch.times] }),
      flush: () => s.sent.push({ kind: 'flush' }),
    });
  },
);

async function show(s: Scenario, from: number, to: number): Promise<void> {
  assert.ok(s.feed, 'Expected a video');
  for (let time = from; time <= to + 1e-9; time += 1 / FEED_FPS) {
    s.feed.show(time);
    await s.feed.settled();
    const newest = s.sent.flatMap((sent) => (sent.kind === 'samples' ? sent.times : [])).at(-1);
    s.mostAhead = Math.max(s.mostAhead, (newest ?? time) - time);
  }
}

When(
  'the video world shows the video from {int} s to {int} s',
  async function (this: RidrsWorld, from: number, to: number) {
    await show(scenario(this), from, to);
  },
);

When(
  'the video world shows the video from {int} s to {int} s and then from {int} s to {int} s',
  async function (this: RidrsWorld, from: number, to: number, then: number, thenTo: number) {
    const s = scenario(this);
    await show(s, from, to);
    await show(s, then, thenTo);
  },
);

/** The sample times sent after the `flushes`-th flush. */
function sentAfter(s: Scenario, flushes: number): number[] {
  let seen = 0;
  const times: number[] = [];
  for (const sent of s.sent) {
    if (sent.kind === 'flush') {
      seen += 1;
    } else if (seen === flushes) {
      times.push(...sent.times);
    }
  }
  return times;
}

function fromOnEachOnce(times: readonly number[], from: number): void {
  assert.ok(times.length > 0, 'No samples were sent');
  assert.ok(Math.abs((times[0] ?? 0) - from) < 1e-9, `The first sample sent is at ${times[0]} s`);
  for (let i = 1; i < times.length; i += 1) {
    const gap = (times[i] ?? 0) - (times[i - 1] ?? 0);
    assert.ok(Math.abs(gap - 1 / FEED_FPS) < 1e-9, `After ${times[i - 1]} s came ${times[i]} s`);
  }
}

Then(
  'the layer got the samples from {int} s on, each once, in decoding order',
  function (this: RidrsWorld, from: number) {
    fromOnEachOnce(sentAfter(scenario(this), 0), from);
  },
);

Then(
  'it never had more than {int} s of video ahead of the shown time',
  function (this: RidrsWorld, ahead: number) {
    const s = scenario(this);
    assert.ok(s.mostAhead > ahead - 0.1, `The layer had only ${s.mostAhead.toFixed(2)} s ahead`);
    assert.ok(s.mostAhead <= ahead + 1e-9, `The layer had ${s.mostAhead.toFixed(2)} s ahead`);
  },
);

Then('the layer was flushed once', function (this: RidrsWorld) {
  assert.equal(scenario(this).sent.filter(({ kind }) => kind === 'flush').length, 1);
});

Then(
  'after the flush it got the samples from {int} s on',
  function (this: RidrsWorld, from: number) {
    fromOnEachOnce(sentAfter(scenario(this), 1), from);
  },
);

// --- The output ----------------------------------------------------------------------------------

Given('the app has no native video layer', function (this: RidrsWorld) {
  scenario(this).view = undefined;
});

Given('the app has a native video layer', function (this: RidrsWorld) {
  scenario(this).view = { status: 'idle' };
});

When('the video world shows the route', function (this: RidrsWorld) {
  const s = scenario(this);
  s.output = new VideoOutput((reason) => s.failures.push(reason));
  s.output.view(s.view);
});

function output(s: Scenario): VideoOutput {
  assert.ok(s.output, 'The route is not shown');
  return s.output;
}

When('the layer reports that it shows the video', function (this: RidrsWorld) {
  output(scenario(this)).view({ status: 'shown', frames: 1 });
});

When('the layer fails with {string}', function (this: RidrsWorld, reason: string) {
  output(scenario(this)).view({ status: 'failed', reason });
});

Then('the video is drawn in the canvas', function (this: RidrsWorld) {
  assert.equal(output(scenario(this)).output, 'canvas');
});

Then('the video is shown by the layer', function (this: RidrsWorld) {
  assert.equal(output(scenario(this)).output, 'layer');
});

Then('the canvas draws nothing', function (this: RidrsWorld) {
  assert.notEqual(output(scenario(this)).output, 'canvas');
});

Then(
  'the video world told that the native layer failed with {string}',
  function (this: RidrsWorld, reason: string) {
    assert.deepEqual(scenario(this).failures, [reason]);
  },
);
