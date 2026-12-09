// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  type RoadWindowTimetable,
  roadWindowCloseService,
  roadWindowOpenService,
  roadWindowState,
  roadWindowTimetableService,
} from '@ridrs/contracts';

/** What the stand-in has been asked, for the scenarios' steps. */
export interface FixtureRoadWindow {
  opened: { title: string; points: [number, number, number][]; terrain?: string }[];
  timetables: RoadWindowTimetable[];
  closed: number;
}

const KEY = '__ridrsFixtureRoadWindow';

/** The stand-in's record: shared with the scenarios' steps through the global scope. */
export function fixtureRoadWindow(): FixtureRoadWindow {
  const scope = globalThis as unknown as Record<string, FixtureRoadWindow | undefined>;
  scope[KEY] ??= { opened: [], timetables: [], closed: 0 };
  return scope[KEY];
}

/** Stands in for `world-road-window-tauri`: no window, it keeps what it was asked and says so. */
export default definePlugin({
  initialize(ctx) {
    const record = fixtureRoadWindow();
    ctx.services.provide(roadWindowOpenService, async (request) => {
      record.opened.push(request);
      ctx.state.set(roadWindowState, 'window', { status: 'open' });
      return {};
    });
    ctx.services.provide(roadWindowTimetableService, async (table) => {
      record.timetables.push(table);
      return {};
    });
    ctx.services.provide(roadWindowCloseService, async () => {
      record.closed += 1;
      ctx.state.set(roadWindowState, 'window', { status: 'closed' });
      return {};
    });
  },
  start(ctx) {
    ctx.state.set(roadWindowState, 'window', { status: 'closed' });
  },
});
