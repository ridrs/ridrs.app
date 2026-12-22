// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash } from 'node:crypto';
import type { HttpClient, MediaFiles } from '@ridrs/contracts';
import { expect, it } from 'vitest';
import { downloadRoad } from './continuous.ts';

it('keeps the previous Scenic pair after an incomplete or corrupt update and a cold start', async () => {
  const id = 'video-source-scenic/V2Gexample1';
  const store = new Map<string, Uint8Array>();
  const media: MediaFiles = {
    stream: async () => {
      throw Error('offline');
    },
    exists: async (key) => store.has(key),
    read: async (key) => {
      const bytes = store.get(key);
      if (!bytes) throw Error('missing');
      return bytes;
    },
    write: async (key, bytes) => {
      store.set(key, bytes);
    },
    move: async (a, b) => {
      store.set(b, await media.read(a));
      store.delete(a);
    },
    remove: async (key) => {
      store.delete(key);
    },
    location: (key) => key,
    url: (key) => key,
    entries: async () => [],
    writeFrom: async () => {},
  };
  const gpx = 'GPX';
  const clock = JSON.stringify({
    format: 'ridrs-video-playback',
    version: 1,
    video_id: 'V2Gexample1',
    length_m: 100,
    segments: [
      {
        kind: 'video',
        from_m: 0,
        to_m: 100,
        anchors: [
          [0, 1],
          [100, 11],
        ],
      },
    ],
  });
  const sha = (text: string) => createHash('sha256').update(text).digest('hex');
  const edition = (revision: string) => ({
    revision,
    url: 'https://example.org/V2Gexample1/road/' + revision + '/',
    distance: 100,
    missing: 0,
    ascent: 0,
    road: sha(gpx),
    playback: sha(clock),
  });
  const http = (body: string): HttpClient => ({
    request: async ({ url }) => ({
      status: 200,
      headers: {},
      body: url.endsWith('gpx') ? gpx : body,
    }),
  });
  const first = edition(sha('first')),
    second = edition(sha('second'));
  const before = await downloadRoad(id, first, media, http(clock));
  expect(before.videos?.offers).toEqual([id]);
  expect(await downloadRoad(id, second, media, http('damaged'))).toEqual(before);
  expect(await downloadRoad(id, second, media)).toEqual(before);
  const after = await downloadRoad(id, second, media, http(clock));
  expect(after.world.road?.revision).toBe(second.revision);
  expect(await downloadRoad(id, second, media)).toEqual(after);
  const original = before.files['route.gpx'];
  if (!original) throw new Error('Missing GPX');
  expect(store.has(original)).toBe(true);
});
