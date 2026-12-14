// SPDX-License-Identifier: AGPL-3.0-or-later

import { fragmentIndexOf, fragmentIndexStore, isFragmented } from './fragment-index.ts';
import { openReadAhead } from './open-read-ahead.ts';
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
    const { video, cache } = await openReadAhead(url);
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
 * and kept. For a stream also warm the native range cache from the preceding keyframe through
 * the first five seconds of the stretch, without starting the ride's five-minute read-ahead.
 */
export async function prepareVideo(
  url: string,
  start?: number,
  signal?: AbortSignal,
): Promise<void> {
  const http = httpRangeReader(url);
  const fragments = { read: http, store: fragmentIndexStore(), key: url };
  if (await isFragmented(http)) await fragmentIndexOf(fragments, http.size());
  if (start === undefined || signal?.aborted) return;
  const video = await openVideo(http, http.size, { fragments });
  const next = video.samplesFrom(await video.keyframeAt(start));
  while (!signal?.aborted) {
    const samples = await next();
    if (samples.length === 0 || samples.some(({ time }) => time >= start + 5)) break;
  }
}
