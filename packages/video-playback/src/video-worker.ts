// SPDX-License-Identifier: AGPL-3.0-or-later

/// <reference lib="webworker" />

import { openReadAhead } from './open-read-ahead.ts';
import type { ReadAhead } from './read-ahead.ts';
import { type Port, serveVideo } from './video-channel.ts';

/*
 * The worker that reads and demuxes a route's video beside the render thread (plan
 * video-streaming, phase 1): one per opened video, ended with it.
 */

let cache: ReadAhead | undefined;

serveVideo(
  self as unknown as Port,
  async (url) => {
    const opened = await openReadAhead(url);
    cache = opened.cache;
    return opened.video;
  },
  () => ({ bytesAhead: cache?.bytesAhead ?? 0, held: cache?.held ?? 0 }),
);
