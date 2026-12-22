// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { After, Given, Then, When } from '@cucumber/cucumber';
import type { MediaFiles, MediaStream, MediaStreamSource } from '@ridrs/contracts';
import { segmentIndexOf } from '../../packages/video-playback/src/fragment-index.ts';
import { openReadAhead } from '../../packages/video-playback/src/open-read-ahead.ts';
import { prepareVideo } from '../../packages/video-playback/src/open-video.ts';
import * as channel from '../../packages/video-playback/src/video-channel.ts';
import { createNodeFetch } from '../../plugins/data-fetch-node/fetch.ts';
import { createNodeMediaFiles } from '../../plugins/storage-media-node/media.ts';
import {
  FRAGMENTED_TEST_PATTERN,
  type SimulatedVideoHost,
  simulatedVideoHost,
} from '../support/simulated-video-host.ts';
import type { RidrsWorld } from '../support/world.ts';

const FIXTURES = join(import.meta.dirname, '../../packages/video-playback/src/fixtures');

/** The streams of a scenario (ADR 0178), beside the world rather than in it. */
interface Streaming {
  host?: SimulatedVideoHost;
  root?: string;
  readTimeout?: number;
  media?: MediaFiles;
  readonly streams: Map<string, MediaStream>;
  read?: Promise<Response>;
  downloadError?: unknown;
  /** The bytes per second of video the simulated host serves. */
  bitrate?: number;
}

const streamings = new WeakMap<RidrsWorld, Streaming>();

function streaming(world: RidrsWorld): Streaming {
  let found = streamings.get(world);
  if (!found) {
    found = { streams: new Map() };
    streamings.set(world, found);
  }
  return found;
}

function host(world: RidrsWorld): SimulatedVideoHost {
  const { host: found } = streaming(world);
  assert.ok(found, 'no simulated video host');
  return found;
}

async function media(world: RidrsWorld): Promise<{ media: MediaFiles; root: string }> {
  const it = streaming(world);
  if (!it.media || !it.root) {
    it.root = await mkdtemp(join(tmpdir(), 'ridrs-streams-'));
    it.media = createNodeMediaFiles(
      it.root,
      it.readTimeout ? { streamReadTimeout: it.readTimeout } : {},
    );
  }
  return { media: it.media, root: it.root };
}

function stream(world: RidrsWorld, path: string): MediaStream {
  const found = streaming(world).streams.get(path);
  assert.ok(found, `no stream at "${path}"`);
  return found;
}

const source = (world: RidrsWorld, token: string, expires?: number): MediaStreamSource => ({
  url: host(world).url(token),
  size: host(world).bytes.length,
  ...(expires === undefined ? {} : { expires }),
});

async function read(world: RidrsWorld, path: string, from: number, to: number): Promise<Response> {
  const { media: files } = await media(world);
  return fetch(files.url(path), { headers: { Range: `bytes=${from}-${to}` } });
}

async function eventually(check: () => Promise<boolean>, what: string): Promise<void> {
  for (let tries = 0; tries < 200; tries += 1) {
    if (await check()) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  assert.fail(`not within 2 s: ${what}`);
}

Given(
  'a simulated video host serving the fragmented test pattern with the token {string}',
  async function (this: RidrsWorld, token: string) {
    streaming(this).host = await simulatedVideoHost(FRAGMENTED_TEST_PATTERN, token);
  },
);

Given(
  'a simulated video host serving {word} with the token {string}',
  async function (this: RidrsWorld, file: string, token: string) {
    await streaming(this).host?.close();
    streaming(this).host = await simulatedVideoHost(join(FIXTURES, file), token);
  },
);

When(
  "the video world plays {int} s of the video at the simulated video host's URL, read in blocks of {int} KB",
  async function (this: RidrsWorld, seconds: number, kB: number) {
    const { video } = await openReadAhead(host(this).url('a'), {
      blockBytes: kB * 1024,
      initialAheadBytes: kB * 1024,
    });
    const next = video.samplesFrom(await video.keyframeAt(0));
    for (let shown = 0; shown < seconds; ) {
      const batch = await next();
      if (batch.length === 0) break;
      shown = Math.max(shown, ...batch.map((sample) => sample.time));
    }
    // The blocks ahead that the last batch asked for.
    await new Promise((done) => setTimeout(done, 100));
    streaming(this).bitrate = host(this).bytes.length / 20;
  },
);

Then(
  "the video world's later reads asked to read about {int} s of the video ahead",
  function (this: RidrsWorld, seconds: number) {
    const asked = host(this).requests.flatMap(({ readAhead }) => (readAhead ? [readAhead] : []));
    assert.ok(asked.length > 0, 'No read asked to read ahead');
    const expected = (streaming(this).bitrate ?? 0) * seconds;
    const last = asked.at(-1) ?? 0;
    assert.ok(
      Math.abs(last - expected) < expected * 0.5,
      `Asked ${last} bytes ahead, not about ${expected}`,
    );
  },
);

Given(
  'the simulated video host takes only the token {string}',
  function (this: RidrsWorld, token: string) {
    host(this).take(token);
  },
);

Given(
  'the media storage waits {int} s for a new URL',
  function (this: RidrsWorld, seconds: number) {
    streaming(this).readTimeout = seconds * 1000;
  },
);

Given(
  'the media storage holds a file {string} saying {string}',
  async function (this: RidrsWorld, path: string, text: string) {
    const { root } = await media(this);
    const file = join(root, ...path.split('/'));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  },
);

Given(
  'the simulated video host answers with the first interval instead',
  function (this: RidrsWorld) {
    host(this).answerFromStart();
  },
);

When(
  /^the media storage resumes "([^"]+)" after (1000 bytes|the last byte)$/,
  async function (this: RidrsWorld, target: string, part: string) {
    const { media: files } = await media(this);
    const { bytes } = host(this);
    const url = host(this).url('a');
    const file = files.location(target);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.part`, part === 'the last byte' ? bytes : bytes.subarray(0, 1000));
    await writeFile(`${file}.part.json`, JSON.stringify({ url, etag: '"v1"' }));
    try {
      await createNodeFetch(files).fetch({ url, target });
    } catch (error) {
      streaming(this).downloadError = error;
    }
  },
);

Then('the download failed with a range error', function (this: RidrsWorld) {
  assert.match(String(streaming(this).downloadError), /Content-Range/);
});

Then(
  'the downloaded {string} matches the fragmented test pattern',
  async function (this: RidrsWorld, target: string) {
    assert.equal(streaming(this).downloadError, undefined);
    const { media: files } = await media(this);
    assert.deepEqual(new Uint8Array(await files.read(target)), host(this).bytes);
  },
);

Then(
  'the last request to the simulated video host was for the whole file',
  function (this: RidrsWorld) {
    assert.equal(host(this).requests.length, 2);
    assert.equal(host(this).requests.at(-1)?.range, undefined);
  },
);

async function streamFrom(
  world: RidrsWorld,
  path: string,
  token: string,
  expires?: number,
): Promise<void> {
  const { media: files } = await media(world);
  streaming(world).streams.set(
    path,
    await files.stream(path, source(world, token, expires), () => {}),
  );
}

When(
  'the media storage streams {string} from the simulated video host with the token {string}',
  async function (this: RidrsWorld, path: string, token: string) {
    await streamFrom(this, path, token);
  },
);

When(
  'the media storage streams {string} from the simulated video host with the token {string}, expiring in {int} minutes',
  async function (this: RidrsWorld, path: string, token: string, minutes: number) {
    await streamFrom(this, path, token, Date.now() + minutes * 60_000);
  },
);

When(
  'the stream of {string} is renewed with the token {string}',
  async function (this: RidrsWorld, path: string, token: string) {
    await stream(this, path).renew(source(this, token));
  },
);

When(
  'the stream of {string} is renewed with a URL of {int} bytes',
  async function (this: RidrsWorld, path: string, size: number) {
    await assert.rejects(stream(this, path).renew({ ...source(this, 'a'), size }));
  },
);

When('the stream of {string} is closed', async function (this: RidrsWorld, path: string) {
  await stream(this, path).close();
  streaming(this).streams.delete(path);
});

When(
  'a read of bytes {int} to {int} at the media URL of {string} starts',
  function (this: RidrsWorld, from: number, to: number, path: string) {
    streaming(this).read = read(this, path, from, to);
  },
);

Then(
  'bytes {int} to {int} at the media URL of {string} are those of the fragmented test pattern',
  async function (this: RidrsWorld, from: number, to: number, path: string) {
    const answer = await read(this, path, from, to);
    assert.equal(answer.status, 206);
    assert.deepEqual(
      new Uint8Array(await answer.arrayBuffer()),
      host(this).bytes.subarray(from, to + 1),
    );
  },
);

Then(
  'that read gets bytes {int} to {int} of the fragmented test pattern',
  async function (this: RidrsWorld, from: number, to: number) {
    const pending = streaming(this).read;
    assert.ok(pending, 'no read started');
    const answer = await pending;
    assert.equal(answer.status, 206);
    assert.deepEqual(
      new Uint8Array(await answer.arrayBuffer()),
      host(this).bytes.subarray(from, to + 1),
    );
  },
);

Then(
  'a read of bytes {int} to {int} at the media URL of {string} is answered with HTTP {int}',
  async function (this: RidrsWorld, from: number, to: number, path: string, status: number) {
    assert.equal((await read(this, path, from, to)).status, status);
  },
);

Then(
  'the media URL of {string} serves {string}',
  async function (this: RidrsWorld, path: string, text: string) {
    const { media: files } = await media(this);
    assert.equal(new TextDecoder().decode(await files.read(path)), text);
    assert.equal(files.url(path).startsWith('file:'), true, 'the file, not a stream');
  },
);

Then('the stream of {string} needs no new URL', async function (this: RidrsWorld, path: string) {
  assert.equal((await stream(this, path).state()).needsUrl, undefined);
});

Then(
  'the stream of {string} needs a new URL because it was {string}',
  async function (this: RidrsWorld, path: string, need: string) {
    await eventually(
      async () => (await stream(this, path).state()).needsUrl === need,
      `needs a new URL: ${need}`,
    );
  },
);

Then('the stream of {string} has failed', async function (this: RidrsWorld, path: string) {
  assert.ok((await stream(this, path).state()).failed);
});

After(async function (this: RidrsWorld) {
  const it = streamings.get(this);
  if (!it) return;
  for (const open of it.streams.values()) await open.close();
  await it.host?.close();
  if (it.root) await rm(it.root, { recursive: true, force: true });
});

When(
  'the briefing prepares the stream from second {int}',
  async function (this: RidrsWorld, time: number) {
    await prepareVideo(host(this).url('a'), time);
  },
);

Then(
  'the host served the samples around second {int}',
  async function (this: RidrsWorld, time: number) {
    const { bytes, requests } = host(this);
    const index = await segmentIndexOf(async (at, length) => bytes.subarray(at, at + length));
    // The DASH fixture has one fragment per second. Check media bytes, not its box header.
    const fragment = index?.fragments[time];
    assert.ok(fragment);
    const sample = fragment.offset + 1024;
    assert.ok(
      requests.some(({ range }) => {
        const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range ?? '') ?? [];
        return Number(from) <= sample && Number(to) >= sample;
      }),
    );
  },
);

When(
  'the briefing asks the video worker to prepare the stream from second {int}',
  async function (this: RidrsWorld, time: number) {
    const { port1, port2 } = new MessageChannel();
    try {
      channel.serveVideo(
        port1 as unknown as channel.Port,
        async () => {
          throw new Error('The briefing started playback');
        },
        () => ({ bytesAhead: 0, held: 0 }),
      );
      await channel.prepareRemoteVideo(port2 as unknown as channel.Port, host(this).url('a'), time);
    } finally {
      port1.close();
      port2.close();
    }
  },
);
