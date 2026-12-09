// SPDX-License-Identifier: AGPL-3.0-or-later

import { fragmentIndexOf, fragmentIndexStore, isFragmented } from './fragment-index.ts';
import { readAhead, readAheadVideo } from './read-ahead.ts';
import { openRemoteVideo, type Port, type RemoteVideo } from './video-channel.ts';
import { httpRangeReader } from './video-index.ts';
import { openVideo } from './video-source.ts';

/**
 * Opens a route's video (or a refined stretch's) read far ahead in a worker of its own (plan
 * video-streaming, phase 1); `close` ends the worker. Where there are no workers, the same
 * read-ahead runs on this thread.
 */
export async function openRouteVideo(url: string): Promise<RemoteVideo> {
  if (typeof Worker === 'undefined') {
    const http = httpRangeReader(url);
    const cache = readAhead(http, http.size);
    const fragments = { read: http, store: fragmentIndexStore(), key: url };
    const video = readAheadVideo(await openVideo(cache.read, http.size, { fragments }), cache);
    return {
      ...video,
      get readAhead() {
        return { bytesAhead: cache.bytesAhead, held: cache.held };
      },
      close: () => undefined,
    };
  }
  const worker = new Worker(new URL('./video-worker.ts', import.meta.url), {
    type: 'module',
    name: 'ridrs-video',
  });
  const failed = new Promise<never>((_, reject) => {
    worker.addEventListener('error', (event) => {
      worker.terminate();
      reject(new Error(`The video worker failed: ${event.message}`));
    });
  });
  return Promise.race([
    openRemoteVideo(worker as unknown as Port, url, () => worker.terminate()),
    failed,
  ]);
}

/**
 * Readies a video before it is opened (ADR 0161): a fragmented MP4 gets its fragment index read
 * and kept, which on a share takes some seconds the first time. Anything else needs nothing.
 */
export async function prepareVideo(url: string): Promise<void> {
  const http = httpRangeReader(url);
  if (!(await isFragmented(http))) return;
  await fragmentIndexOf({ read: http, store: fragmentIndexStore(), key: url }, http.size());
}
