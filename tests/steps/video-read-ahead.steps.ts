// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { After, Given, Then, When } from '@cucumber/cucumber';
import {
  type FrameDecoder,
  FramePlayer,
} from '../../plugins/ui-world-video/client/frame-player.ts';
import {
  type ReadAhead,
  readAhead,
  readAheadVideo,
} from '../../plugins/ui-world-video/client/read-ahead.ts';
import {
  openRemoteVideo,
  type Port,
  serveVideo,
} from '../../plugins/ui-world-video/client/video-channel.ts';
import type { RangeReader } from '../../plugins/ui-world-video/client/video-index.ts';
import { openVideo, type VideoSource } from '../../plugins/ui-world-video/client/video-source.ts';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The video world over a network share, headless: the share answers every read after a turn of
 * the event loop and can stop answering altogether. The frame player feeds a decoder that stands
 * in for WebCodecs and outputs every chunk at once. The rider moves at the render clock, 60 frames
 * per second of video time; the shown picture is the last frame the player gave. "In a worker"
 * is the real channel over a `MessageChannel`, as a worker's port is.
 */

const FIXTURES = new URL('../../plugins/ui-world-video/client/fixtures/', import.meta.url);
const FPS = 30;
const STEP = 1 / 60;

interface Frame {
  readonly timestamp: number;
  close(): void;
}

interface Scenario {
  file: Uint8Array;
  reads: { offset: number; length: number }[];
  silent: boolean;
  aheadSeconds: number;
  blockBytes: number;
  maxBytes: number;
  inWorker: boolean;
  cache?: ReadAhead;
  video?: VideoSource;
  player?: FramePlayer<Frame>;
  channel?: MessageChannel;
  shown: { time: number; picture: number | undefined }[];
  picture?: number;
}

const scenarios = new WeakMap<RidrsWorld, Scenario>();

function scenario(world: RidrsWorld): Scenario {
  const found = scenarios.get(world);
  assert.ok(found, 'No video on a share');
  return found;
}

/** A turn of the event loop: the share's answers and the channel's messages come in turns. */
const turn = () => new Promise((resolve) => setImmediate(resolve));
const settle = async () => {
  for (let i = 0; i < 3; i += 1) await turn();
};

function share(s: Scenario): RangeReader {
  return async (offset, length) => {
    s.reads.push({ offset, length });
    await turn();
    if (s.silent) {
      return new Promise<Uint8Array>(() => undefined);
    }
    return s.file.subarray(offset, Math.min(s.file.length, offset + length));
  };
}

async function open(s: Scenario): Promise<void> {
  const size = () => s.file.length;
  const local = async () => {
    const cache = readAhead(share(s), size, {
      blockBytes: s.blockBytes,
      maxBytes: s.maxBytes,
      initialAheadBytes: s.blockBytes,
    });
    s.cache = cache;
    return readAheadVideo(await openVideo(cache.read, size), cache, s.aheadSeconds);
  };
  if (s.inWorker) {
    const channel = new MessageChannel();
    s.channel = channel;
    serveVideo(channel.port1 as unknown as Port, local, () => ({
      bytesAhead: s.cache?.bytesAhead ?? 0,
      held: s.cache?.held ?? 0,
    }));
    s.video = await openRemoteVideo(
      channel.port2 as unknown as Port,
      'ridrs-media://localhost/route.webm',
    );
  } else {
    s.video = await local();
  }
  s.player = new FramePlayer<Frame>(s.video, (output) => {
    const decoder: FrameDecoder = {
      decodeQueueSize: 0,
      configure: () => undefined,
      decode: ({ timestamp }) => output({ timestamp, close: () => undefined }),
      flush: async () => undefined,
      reset: () => undefined,
      close: () => undefined,
    };
    return decoder;
  });
}

async function ride(s: Scenario, from: number, to: number): Promise<void> {
  if (!s.player) {
    await open(s);
  }
  const player = s.player as FramePlayer<Frame>;
  for (let time = from; time <= to + 1e-9; time += STEP) {
    const frame = player.frameAt(time);
    if (frame) {
      s.picture = frame.timestamp / 1e6;
    }
    s.shown.push({ time, picture: s.picture });
    await settle();
  }
  assert.equal(player.error, undefined);
}

After(function (this: RidrsWorld) {
  const s = scenarios.get(this);
  s?.player?.close();
  s?.channel?.port1.close();
  s?.channel?.port2.close();
});

Given(
  'the {int} s test pattern {word} on a network share',
  function (this: RidrsWorld, _seconds: number, file: string) {
    scenarios.set(this, {
      file: new Uint8Array(readFileSync(new URL(file, FIXTURES))),
      reads: [],
      silent: false,
      aheadSeconds: 60,
      blockBytes: 4 * 1024 * 1024,
      maxBytes: 256 * 1024 * 1024,
      inWorker: false,
      shown: [],
    });
  },
);

Given(
  'the video is read ahead {int} s in blocks of {int} KB, keeping at most {int} KB',
  function (this: RidrsWorld, seconds: number, block: number, most: number) {
    const s = scenario(this);
    s.aheadSeconds = seconds;
    s.blockBytes = block * 1024;
    s.maxBytes = most * 1024;
  },
);

When('the video is opened in a worker', function (this: RidrsWorld) {
  scenario(this).inWorker = true;
});

When(
  'the rider rides on from {float} s to {float} s of the video',
  async function (this: RidrsWorld, from: number, to: number) {
    await ride(scenario(this), from, to);
  },
);

When(
  'the video world reads {int} bytes at {int} places {int} KB apart',
  async function (this: RidrsWorld, length: number, places: number, apart: number) {
    const s = scenario(this);
    const cache = readAhead(share(s), () => s.file.length, {
      blockBytes: s.blockBytes,
      maxBytes: s.maxBytes,
      initialAheadBytes: s.blockBytes,
    });
    s.cache = cache;
    for (let i = 0; i < places; i += 1) {
      await cache.read(i * apart * 1024 + 100, length);
    }
    await settle();
  },
);

When(
  'the video world reads a {int}-byte header and the {int} KB behind it at {int} places {int} KB apart',
  async function (this: RidrsWorld, header: number, body: number, places: number, apart: number) {
    const s = scenario(this);
    const cache = readAhead(share(s), () => s.file.length, {
      blockBytes: s.blockBytes,
      maxBytes: s.maxBytes,
      initialAheadBytes: s.blockBytes,
    });
    s.cache = cache;
    for (let i = 0; i < places; i += 1) {
      const at = i * apart * 1024 + 100;
      await cache.read(at, header);
      await cache.read(at + header, body * 1024);
    }
    await settle();
  },
);

Then('the share sent fewer than {int} KB', function (this: RidrsWorld, most: number) {
  const s = scenario(this);
  const sent = s.reads.reduce(
    (sum, { offset, length }) => sum + Math.max(0, Math.min(length, s.file.length - offset)),
    0,
  );
  assert.ok(sent < most * 1024, `The share sent ${sent} bytes`);
});

When('the share stops answering', function (this: RidrsWorld) {
  scenario(this).silent = true;
});

Then('the share was asked fewer than {int} times', function (this: RidrsWorld, most: number) {
  const { reads } = scenario(this);
  assert.ok(reads.length < most, `The share was asked ${reads.length} times`);
});

Then('every read of the share started at a block boundary', function (this: RidrsWorld) {
  const s = scenario(this);
  assert.deepEqual(s.reads.filter(({ offset }) => offset % s.blockBytes !== 0).slice(0, 5), []);
});

Then(
  'the video world can still show the frame at {float} s',
  async function (this: RidrsWorld, time: number) {
    const s = scenario(this);
    const player = s.player as FramePlayer<Frame>;
    let shown: number | undefined;
    for (let i = 0; i < 120 && shown === undefined; i += 1) {
      const frame = player.frameAt(time);
      if (frame && frame.timestamp / 1e6 > time - 1 / FPS - 1e-4) {
        shown = frame.timestamp / 1e6;
      }
      await settle();
    }
    assert.ok(shown !== undefined, `The frame at ${time} s did not come without the share`);
  },
);

Then(
  'the picture kept up with the rider from {float} s to {float} s',
  function (this: RidrsWorld, from: number, to: number) {
    // The frame at or before the time, at most one frame and one render frame behind it.
    const wrong = scenario(this)
      .shown.filter(({ time }) => time >= from + 2 * STEP && time < to - 1e-9)
      .filter(
        ({ time, picture }) =>
          picture === undefined || picture > time + 1e-4 || picture < time - 1 / FPS - STEP - 1e-4,
      );
    assert.deepEqual(wrong.slice(0, 5), []);
  },
);

Then('the read-ahead never held more than {int} KB', function (this: RidrsWorld, most: number) {
  const held = scenario(this).cache?.mostHeld ?? 0;
  assert.ok(held > 0, 'Nothing was read ahead');
  assert.ok(held <= most * 1024, `${held} bytes were held`);
});

Then('only the worker read the file', function (this: RidrsWorld) {
  const s = scenario(this);
  assert.ok(s.video && 'readAhead' in s.video, 'The video was not read in a worker');
  assert.ok(s.reads.length > 0, 'The worker read nothing');
  assert.ok(
    (s.video as { readAhead: { held: number } }).readAhead.held > 0,
    'The worker told of no read-ahead',
  );
});
