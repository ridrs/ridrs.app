// SPDX-License-Identifier: AGPL-3.0-or-later

/// <reference lib="webworker" />

import { fragmentIndexStore } from './fragment-index.ts';
import { READ_AHEAD, type ReadAhead, readAhead, readAheadVideo } from './read-ahead.ts';
import { type Port, serveVideo } from './video-channel.ts';
import { httpRangeReader } from './video-index.ts';
import { openVideo } from './video-source.ts';

/*
 * The worker that reads and demuxes a route's video beside the render thread (plan
 * video-streaming, phase 1): one per opened video, ended with it.
 */

let cache: ReadAhead | undefined;

serveVideo(
  self as unknown as Port,
  async (url) => {
    const http = httpRangeReader(url);
    cache = readAhead(http, http.size);
    const fragments = { read: http, store: fragmentIndexStore(), key: url };
    return readAheadVideo(
      await openVideo(cache.read, http.size, { fragments }),
      cache,
      READ_AHEAD.aheadSeconds,
    );
  },
  () => ({ bytesAhead: cache?.bytesAhead ?? 0, held: cache?.held ?? 0 }),
);
