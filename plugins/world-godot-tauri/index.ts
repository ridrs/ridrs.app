// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  GODOT_VIEW_KEY,
  godotViewStartService,
  godotViewState,
  godotViewStopService,
  godotViewTimetableService,
} from '@ridrs/contracts';
import { invoke } from '@tauri-apps/api/core';
import { GodotViewProvider } from '@ridrs/godot-view';

const providers = new WeakMap<object, GodotViewProvider>();

/**
 * `world.godot-view` in the native app (ADR 0166, after ADR 0100): a scene drawn by Godot under the
 * web view, on the Mac. Elsewhere the app has no such commands and the state says `unavailable`.
 */
export default definePlugin({
  async start(ctx) {
    const view = new GodotViewProvider(
      invoke,
      (state) => {
        if (!ctx.signal.aborted) ctx.state.set(godotViewState, GODOT_VIEW_KEY, state);
      },
      (interval, callback) => {
        const task = ctx.clock.scheduleEvery(interval, callback);
        return () => ctx.clock.cancel(task);
      },
    );
    providers.set(ctx, view);
    ctx.services.provide(godotViewStartService, async ({ scene, files }) => {
      await view.start(scene, files);
      return {};
    });
    ctx.services.provide(godotViewTimetableService, async (table) => {
      await view.timetable(table);
      return {};
    });
    ctx.services.provide(godotViewStopService, async () => {
      await view.stop();
      return {};
    });
    await view.mount();
  },
  async stop(ctx) {
    const provider = providers.get(ctx);
    await provider?.stop().catch(() => undefined);
    provider?.dispose();
    providers.delete(ctx);
  },
});
