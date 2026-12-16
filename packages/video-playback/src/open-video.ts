// SPDX-License-Identifier: AGPL-3.0-or-later

import { openReadAhead } from './open-read-ahead.ts';
import { warmVideo } from './prepare-video.ts';
import {
  openRemoteVideo,
  type Port,
  prepareRemoteVideo,
  type RemoteVideo,
} from './video-channel.ts';

function videoWorker() {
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
  return { worker, port: worker as unknown as Port, failed };
}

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
  const { worker, port, failed } = videoWorker();
  return Promise.race([openRemoteVideo(port, url, () => worker.terminate()), failed]);
}

/** A stream's sample reads and demuxing stay in a short-lived worker. Leaving the
 * briefing stops its outstanding reads without waiting for a slow response. */
export async function prepareVideo(
  url: string,
  start?: number,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) return;
  if (start === undefined || typeof Worker === 'undefined') return warmVideo(url, start, signal);
  const { worker, port, failed } = videoWorker();
  try {
    await Promise.race([prepareRemoteVideo(port, url, start, signal), failed]);
  } finally {
    worker.terminate();
  }
}
