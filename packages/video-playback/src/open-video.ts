// SPDX-License-Identifier: AGPL-3.0-or-later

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
    const video = readAheadVideo(await openVideo(cache.read, http.size), cache);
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
