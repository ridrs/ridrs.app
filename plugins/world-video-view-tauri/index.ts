// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  type VideoView,
  videoViewCloseService,
  videoViewFlushService,
  videoViewOpenService,
  videoViewSamplesService,
  videoViewState,
  videoViewTimetableService,
} from '@ridrs/contracts';
import { Channel, invoke } from '@tauri-apps/api/core';

/** The one key of the app state `world.video-view`. */
const KEY = 'view';

/**
 * Samples as the raw body of `video_view_samples`, without JSON: the count (u32) and 4 bytes of
 * padding, then the times (f64), the sizes (u32), the key flags (u8) and the data, little-endian.
 */
export function packSamples(
  times: Float64Array,
  keys: Uint8Array,
  sizes: Uint32Array,
  data: Uint8Array,
): Uint8Array {
  const count = times.length;
  const body = new Uint8Array(8 + count * 13 + data.byteLength);
  const view = new DataView(body.buffer);
  view.setUint32(0, count, true);
  let at = 8;
  for (const time of times) {
    view.setFloat64(at, time, true);
    at += 8;
  }
  for (const size of sizes) {
    view.setUint32(at, size, true);
    at += 4;
  }
  body.set(keys, at);
  body.set(data, at + count);
  return body;
}

/**
 * `world.video-view` in the native app on the Mac (ADR 0144): the app's commands `video_view_*`
 * (apps/native/src-tauri/src/video_view.rs) show a route's video in an `AVSampleBufferDisplayLayer`
 * below the web view. The app state says whether the layer is there and whether it shows the video.
 */
export default definePlugin({
  async start(ctx) {
    let generation = 0;
    let pending = Promise.resolve();
    // Open and close have to reach AppKit in order even across route sessions.
    const change = (command: () => Promise<void>) => {
      const next = pending.then(command);
      pending = next.catch(() => undefined);
      return next;
    };
    ctx.signal.addEventListener(
      'abort',
      () => {
        generation++;
      },
      { once: true },
    );
    const report = (view: VideoView) => {
      if (!ctx.signal.aborted) ctx.state.set(videoViewState, KEY, view);
    };
    ctx.services.provide(videoViewOpenService, async (request) => {
      // While it is open, the layer reports its status: idle, shown with its frames, or failed.
      const status = new Channel<VideoView>();
      const run = ++generation;
      status.onmessage = (state) => {
        if (run === generation) report(state);
      };
      await change(async () => {
        if (ctx.signal.aborted || run !== generation) return;
        await invoke('video_view_open', {
          video: { ...request, description: request.description ? [...request.description] : null },
          onStatus: status,
        });
      });
      return {};
    });
    ctx.services.provide(videoViewSamplesService, async ({ times, keys, sizes, data }) => {
      await invoke('video_view_samples', packSamples(times, keys, sizes, data));
      return {};
    });
    ctx.services.provide(videoViewTimetableService, async (timetable) => {
      await invoke('video_view_timetable', { timetable });
      return {};
    });
    ctx.services.provide(videoViewFlushService, async () => {
      await invoke('video_view_flush');
      return {};
    });
    ctx.services.provide(videoViewCloseService, async () => {
      const run = ++generation;
      await change(() => invoke<void>('video_view_close'));
      if (run === generation) report({ status: 'idle' });
      return {};
    });
    try {
      await invoke('video_view_available');
      ctx.state.set(videoViewState, KEY, { status: 'idle' });
    } catch (error) {
      ctx.state.set(videoViewState, KEY, { status: 'unavailable', reason: String(error) });
    }
  },
  async stop() {
    await invoke('video_view_close').catch(() => undefined);
  },
});
