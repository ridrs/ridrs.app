// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  mediaPlacesCapability,
  type StreamCache,
  storageMediaCapability,
  streamCacheCapability,
} from '@ridrs/contracts';
import { invoke } from '@tauri-apps/api/core';
import { createTauriMediaFiles } from './media.ts';
import { mediaPlaces } from './places.ts';

/**
 * `storage.media` in the native app, `storage.media-places`, where its videos and music lie
 * (ADR 0131), and `storage.stream-cache`, the cache of streamed videos (ADR 0178). The media root is known once, at initialization, and does not change with the place.
 */
export default definePlugin({
  async initialize(ctx) {
    ctx.capabilities.provide(
      storageMediaCapability,
      createTauriMediaFiles(await invoke<string>('media_root')),
    );
    ctx.capabilities.provide(mediaPlacesCapability, mediaPlaces);
    ctx.capabilities.provide(streamCacheCapability, streamCache);
  },
});

const streamCache: StreamCache = {
  read: () => invoke('media_stream_cache'),
  setLimit: (bytes) => invoke('media_stream_cache_limit', { bytes }),
  clear: () => invoke('media_stream_cache_clear'),
};
