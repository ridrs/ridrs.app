// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  STREAM_CACHE_KEY,
  streamCacheCapability,
  streamCacheSetService,
  streamCacheState,
} from '@ridrs/contracts';

// The cache of streamed videos on the device (ADR 0178), as the app state `storage.stream-cache`:
// what it holds and its limit. `storage.set-stream-cache` sets the limit, clears it or reads it
// anew. Without a storage that keeps a cache, as in the headless app, there is no state, and the
// service says why.
export default definePlugin({
  async start(ctx) {
    const cache = ctx.capabilities.find(streamCacheCapability);
    if (!cache) {
      ctx.services.provide(streamCacheSetService, () => {
        throw new Error('This app keeps no cache of streamed videos');
      });
      return;
    }
    const show = async () => ctx.state.set(streamCacheState, STREAM_CACHE_KEY, await cache.read());
    ctx.services.provide(streamCacheSetService, async ({ limit, clear }) => {
      if (limit !== undefined) await cache.setLimit(limit);
      if (clear) await cache.clear();
      await show();
      return {};
    });
    await show().catch((error: unknown) =>
      ctx.logger.warn({ error }, 'media-stream-cache: the cache cannot be read'),
    );
  },
});
