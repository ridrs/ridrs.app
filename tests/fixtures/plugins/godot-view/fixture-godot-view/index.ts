// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  GODOT_VIEW_KEY,
  type GodotView,
  type GodotViewTimetable,
  godotViewStartService,
  godotViewState,
  godotViewStopService,
  godotViewTimetableService,
} from '@ridrs/contracts';

/** What the stand-in has been asked, for the scenarios' steps. */
export interface FixtureGodotView {
  started: { scene: string; files: { route: string; terrain?: string; world?: string } }[];
  timetables: GodotViewTimetable[];
  stopped: number;
  /** Sets the stand-in's state, as the app would report Godot's. */
  report?: (view: GodotView) => void;
}

const KEY = '__ridrsFixtureGodotView';

/** The stand-in's record: shared with the scenarios' steps through the global scope. */
export function fixtureGodotView(): FixtureGodotView {
  const scope = globalThis as unknown as Record<string, FixtureGodotView | undefined>;
  scope[KEY] ??= { started: [], timetables: [], stopped: 0 };
  return scope[KEY];
}

/** Stands in for `world-godot-tauri`: no Godot, it keeps what it was asked and is `starting`. */
export default definePlugin({
  initialize(ctx) {
    const record = fixtureGodotView();
    const report = (view: GodotView) => ctx.state.set(godotViewState, GODOT_VIEW_KEY, view);
    record.report = report;
    ctx.services.provide(godotViewStartService, async (request) => {
      record.started.push(request);
      report({ state: 'starting', scene: request.scene });
      return {};
    });
    ctx.services.provide(godotViewTimetableService, async (table) => {
      record.timetables.push(table);
      return {};
    });
    ctx.services.provide(godotViewStopService, async () => {
      record.stopped += 1;
      report({ state: 'idle' });
      return {};
    });
  },
  start(ctx) {
    ctx.state.set(godotViewState, GODOT_VIEW_KEY, { state: 'idle' });
  },
});
