// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  type FragmentIndexStore,
  fragmentCount,
  fragmentIndexOf,
  MemoryFragmentIndexes,
} from '@ridrs/video-playback';
import {
  type FrameDecoder,
  FramePlayer,
} from '../../plugins/ui-world-video/client/frame-player.ts';
import { isPqBt2020 } from '../../plugins/ui-world-video/client/hdr.ts';
import type { RangeReader } from '../../plugins/ui-world-video/client/video-index.ts';
import { openVideo, type VideoSource } from '../../plugins/ui-world-video/client/video-source.ts';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The video world's demuxing, headless: the file is read by range as over the media protocol and
 * the frame player feeds a decoder that stands in for WebCodecs (not available in Node). It
 * outputs every chunk at once, so what it shows is what was fed.
 */

const FIXTURES = new URL('../../packages/video-playback/src/fixtures/', import.meta.url);

interface Chunk {
  readonly timestamp: number;
  readonly key: boolean;
}

interface Scenario {
  file?: Uint8Array;
  bytesRead: number;
  /** Every read: from where, how many bytes; those for the fragment index apart. */
  reads: [number, number][];
  indexReads: [number, number][];
  /** Where the video world keeps fragment indexes; none where the scenario does not say. */
  store?: FragmentIndexStore;
  video?: VideoSource;
  failure?: unknown;
  decoded: Chunk[];
  shown?: number;
}

const scenarios = new WeakMap<RidrsWorld, Scenario>();

function scenario(world: RidrsWorld): Scenario {
  let found = scenarios.get(world);
  if (!found) {
    found = { bytesRead: 0, reads: [], indexReads: [], decoded: [] };
    scenarios.set(world, found);
  }
  return found;
}

function reader(s: Scenario, reads = s.reads): RangeReader {
  return async (offset, length) => {
    const file = s.file ?? new Uint8Array();
    const bytes = file.subarray(offset, Math.min(file.length, offset + length));
    s.bytesRead += bytes.length;
    reads.push([offset, bytes.length]);
    return bytes;
  };
}

/** Lets the reads and the lookups of the player run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function show(s: Scenario, time: number): Promise<void> {
  const video = s.video;
  assert.ok(video, `The video did not open: ${String(s.failure)}`);
  const player = new FramePlayer(video, (output) => {
    const decoder: FrameDecoder = {
      decodeQueueSize: 0,
      configure: () => undefined,
      decode: ({ timestamp, key }) => {
        s.decoded.push({ timestamp, key });
        output({ timestamp, close: () => undefined });
      },
      flush: async () => undefined,
      reset: () => {
        s.decoded.length = 0;
      },
      close: () => undefined,
    };
    return decoder;
  });
  for (let i = 0; i < 50 && s.shown === undefined; i += 1) {
    const frame = player.frameAt(time);
    if (frame) {
      s.shown = frame.timestamp / 1e6;
    }
    await settle();
  }
  assert.equal(player.error, undefined);
  player.close();
}

Given(/^the (?:20 s )?test pattern as (\S+)$/, function (this: RidrsWorld, file: string) {
  scenario(this).file = new Uint8Array(readFileSync(new URL(file, FIXTURES)));
});

/**
 * The file with each `mdat` grown by zeros to `kB`: the samples stay where the `moof` boxes say,
 * as their offsets count from the `moof` (default-base-is-moof), and demuxers pass the rest by.
 */
function padded(file: Uint8Array, kB: number): Uint8Array {
  const parts: Uint8Array[] = [];
  const view = new DataView(file.buffer, file.byteOffset, file.length);
  for (let offset = 0; offset + 8 <= file.length; ) {
    const size = view.getUint32(offset);
    const box = file.subarray(offset, offset + size);
    if (String.fromCharCode(...box.subarray(4, 8)) === 'mdat') {
      const grown = new Uint8Array(Math.max(size, kB * 1024));
      grown.set(box);
      new DataView(grown.buffer).setUint32(0, grown.length);
      parts.push(grown);
    } else parts.push(box);
    offset += size;
  }
  resizeSegmentIndex(parts);
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

/** A segment index (`sidx`) among `parts` gets the sizes of the fragments after it, padded or not. */
function resizeSegmentIndex(parts: Uint8Array[]): void {
  const type = (part: Uint8Array) => String.fromCharCode(...part.subarray(4, 8));
  const sidx = parts.find((part) => type(part) === 'sidx');
  if (!sidx) return;
  const view = new DataView(sidx.buffer, sidx.byteOffset, sidx.length);
  const first = 8 + 4 + 4 + 4 + (sidx[8] === 0 ? 8 : 16) + 2 + 2;
  const fragments: number[] = [];
  parts.forEach((part, i) => {
    const next = parts[i + 1];
    if (type(part) === 'moof')
      fragments.push(part.length + (next && type(next) === 'mdat' ? next.length : 0));
  });
  fragments.forEach((size, i) => {
    view.setUint32(first + i * 12, size & 0x7fffffff);
  });
}

Given(
  /^the 20 s test pattern as (\S+), each fragment padded to (\d+) kB$/,
  function (this: RidrsWorld, file: string, kB: string) {
    scenario(this).file = padded(new Uint8Array(readFileSync(new URL(file, FIXTURES))), Number(kB));
  },
);

Given('a file that starts with the bytes of a PNG picture', function (this: RidrsWorld) {
  scenario(this).file = Uint8Array.from([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...new Array(64).fill(0),
  ]);
});

/** Opens the scenario's video, by its fragment index where the scenario keeps one. */
async function open(s: Scenario): Promise<VideoSource> {
  const size = s.file?.length ?? 0;
  const fragments = s.store && { read: reader(s, s.indexReads), store: s.store, key: 'video' };
  return openVideo(reader(s), () => size, fragments ? { fragments } : {});
}

When('the video world opens the video', async function (this: RidrsWorld) {
  const s = scenario(this);
  try {
    s.video = await open(s);
  } catch (error) {
    s.failure = error;
  }
});

/** The top-level boxes of the scenario's file: their type, where they begin and their size. */
function boxes(s: Scenario): { type: string; offset: number; size: number }[] {
  const file = s.file ?? new Uint8Array();
  const view = new DataView(file.buffer, file.byteOffset, file.length);
  const found: { type: string; offset: number; size: number }[] = [];
  for (let offset = 0; offset + 8 <= file.length; ) {
    const size = view.getUint32(offset);
    found.push({
      type: String.fromCharCode(...file.subarray(offset + 4, offset + 8)),
      offset,
      size,
    });
    offset += size;
  }
  return found;
}

/** Whether a read overlaps the bytes from `from` to `to`. */
const overlaps = ([offset, length]: [number, number], from: number, to: number) =>
  offset < to && offset + length > from;

Given('no fragment index is kept for the video', function (this: RidrsWorld) {
  scenario(this).store = new MemoryFragmentIndexes();
});

Given('the fragment index of the video is kept', async function (this: RidrsWorld) {
  const s = scenario(this);
  s.store = new MemoryFragmentIndexes();
  await fragmentIndexOf({ read: reader(s, []), store: s.store, key: 'video' }, s.file?.length ?? 0);
  s.bytesRead = 0;
});

When('the fragment index of the video is read', async function (this: RidrsWorld) {
  const s = scenario(this);
  s.store ??= new MemoryFragmentIndexes();
  await fragmentIndexOf(
    { read: reader(s, s.indexReads), store: s.store, key: 'video' },
    s.file?.length ?? 0,
  );
});

Then(
  'the video world keeps a fragment index of {int} fragments for the video',
  async function (this: RidrsWorld, count: number) {
    const s = scenario(this);
    const kept = await s.store?.get(`video ${s.file?.length}`);
    assert.ok(kept, 'No fragment index is kept');
    assert.equal(fragmentCount(kept), count);
  },
);

Then(
  "reading the fragment index read nothing past the first fragment's start",
  function (this: RidrsWorld) {
    const s = scenario(this);
    const first = boxes(s).find(({ type }) => type === 'moof')?.offset ?? 0;
    assert.ok(s.indexReads.length > 0, 'The fragment index was not read');
    const past = s.indexReads.find(([offset, length]) => offset + length > first);
    assert.equal(past, undefined, `Read ${past} past ${first}`);
  },
);

Given('no fragment index can be kept', function (this: RidrsWorld) {
  scenario(this).store = {
    get: async () => {
      throw new Error('The store is gone');
    },
    set: async () => {
      throw new Error('The store is gone');
    },
  };
});

Then(
  'eventually the video world keeps a fragment index of {int} fragments for the video',
  async function (this: RidrsWorld, count: number) {
    const s = scenario(this);
    let kept: Uint8Array | undefined;
    for (let i = 0; i < 100 && !kept; i += 1) {
      kept = await s.store?.get(`video ${s.file?.length}`);
      if (!kept) await settle();
    }
    assert.ok(kept, 'No fragment index is kept');
    assert.equal(fragmentCount(kept), count);
  },
);

Then('reading the fragment index read none of the media data', function (this: RidrsWorld) {
  const s = scenario(this);
  const media = boxes(s).filter(({ type }) => type === 'mdat');
  assert.ok(s.indexReads.length > 0, 'The fragment index was not read');
  for (const { offset, size } of media) {
    const read = s.indexReads.find((each) => overlaps(each, offset + 8, offset + size));
    assert.equal(read, undefined, `Read ${read} of the media data at ${offset}`);
  }
});

Then(
  'the video world read none of the fragments between the first and the one at {int} s',
  function (this: RidrsWorld, second: number) {
    const s = scenario(this);
    const fragments = boxes(s).filter(({ type }) => type === 'moof');
    const from = fragments[1]?.offset ?? 0;
    const to = fragments[second]?.offset ?? 0;
    assert.ok(to > from, 'The video has too few fragments');
    const read = s.reads.find((each) => overlaps(each, from, to));
    assert.equal(read, undefined, `Read ${read} between ${from} and ${to}`);
  },
);

When(
  'the video world shows the frame at {float} s',
  async function (this: RidrsWorld, time: number) {
    await show(scenario(this), time);
  },
);

Then(
  'the video is {word} of {int} × {int} pixels',
  function (this: RidrsWorld, codec: string, width: number, height: number) {
    const video = scenario(this).video;
    assert.ok(video, `The video did not open: ${String(scenario(this).failure)}`);
    assert.equal(video.codec.split('.')[0], codec);
    assert.deepEqual([video.width, video.height], [width, height]);
  },
);

Then(
  'the frame at {float} s is decoded from the keyframe at {float} s on',
  async function (this: RidrsWorld, time: number, keyframe: number) {
    const s = scenario(this);
    await show(s, time);
    const first = s.decoded[0];
    assert.ok(first, 'Nothing was decoded');
    assert.equal(first.key, true);
    assert.equal((first.timestamp / 1e6).toFixed(3), keyframe.toFixed(3));
  },
);

Then('the video world showed the frame at {float} s', function (this: RidrsWorld, time: number) {
  const shown = scenario(this).shown;
  assert.ok(shown !== undefined, 'No frame was shown');
  // The frame at or before the time: at 30 fps less than one frame earlier.
  assert.ok(shown <= time + 1e-4 && shown > time - 1 / 30, `The frame at ${shown} s was shown`);
});

Then('the video world read less than half of the file', function (this: RidrsWorld) {
  const s = scenario(this);
  assert.ok(
    s.bytesRead < (s.file?.length ?? 0) / 2,
    `${s.bytesRead} of ${s.file?.length} bytes read`,
  );
});

Then('it shows the opened video on the HDR canvas', function (this: RidrsWorld) {
  assert.equal(isPqBt2020(scenario(this).video?.colour), true);
});

Then('opening the video fails with {string}', function (this: RidrsWorld, reason: string) {
  const failure = scenario(this).failure;
  assert.ok(failure instanceof Error, 'The video opened');
  assert.match(failure.message, new RegExp(reason));
});
