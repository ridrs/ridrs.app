// SPDX-License-Identifier: AGPL-3.0-or-later

import { fragmentIndexStore } from './fragment-index.ts';
import {
  READ_AHEAD,
  type ReadAhead,
  type ReadAheadOptions,
  readAhead,
  readAheadVideo,
} from './read-ahead.ts';
import { httpRangeReader } from './video-index.ts';
import { openVideo, type VideoSource } from './video-source.ts';

/** The header that tells a stream behind a media URL how many bytes to fetch ahead (ADR 0178). */
export const STREAM_READ_AHEAD = 'Ridrs-Read-Ahead';

/**
 * Opens the video at `url` read far ahead (ADR 0143), in the thread it is called in. Once the
 * bitrate is known, every read tells a stream behind the URL to fetch `streamAheadSeconds` of the
 * video ahead onto the device (ADR 0178); a file ignores it.
 */
export async function openReadAhead(
  url: string,
  options: ReadAheadOptions = {},
): Promise<{ video: VideoSource; cache: ReadAhead }> {
  let farAhead = 0;
  const http = httpRangeReader(
    url,
    (): Record<string, string> => (farAhead > 0 ? { [STREAM_READ_AHEAD]: String(farAhead) } : {}),
  );
  const cache = readAhead(http, http.size, options);
  const fragments = { read: http, store: fragmentIndexStore(), key: url };
  const video = readAheadVideo(
    await openVideo(cache.read, http.size, { fragments }),
    cache,
    READ_AHEAD.aheadSeconds,
    (bytesPerSecond) => {
      farAhead = Math.round(bytesPerSecond * READ_AHEAD.streamAheadSeconds);
    },
  );
  return { video, cache };
}
