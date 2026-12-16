// SPDX-License-Identifier: AGPL-3.0-or-later

import { fragmentIndexOf, fragmentIndexStore, isFragmented } from './fragment-index.ts';
import { httpRangeReader } from './video-index.ts';
import { openVideo } from './video-source.ts';

/**
 * Readies a video before it is opened (ADR 0161): a fragmented MP4 gets its fragment index read
 * and kept. For a stream also warm the native range cache from the preceding keyframe through
 * the first five seconds of the stretch, without starting the ride's five-minute read-ahead.
 */
export async function warmVideo(url: string, start?: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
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
