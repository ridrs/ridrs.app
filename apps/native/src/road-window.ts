// SPDX-License-Identifier: AGPL-3.0-or-later

import { ROAD_WINDOW_EVENTS, type RoadWindowTimetable as RoadTimetable } from '@ridrs/contracts';
import { GodotViewProvider } from '@ridrs/godot-view';
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';

/*
 * The road window's page (ADR 0162): the route's road in 3D at the rider's distance, beside the
 * video in the main window, drawn by Godot under this window's transparent page (ADR 0166). It
 * gets the route's files once, which Godot reads, and with every physics batch the distance over
 * the display's time (epoch ms, the clock both windows share), which it hands on to Godot; Godot
 * draws with its own frames and holds where the timetable ends.
 */

const said = document.getElementById('said') as HTMLParagraphElement;

const view = new GodotViewProvider(
  invoke,
  (status) => {
    document.body.style.background = status.state === 'shown' ? 'transparent' : '';
    switch (status.state) {
      case 'shown':
        said.textContent = '';
        break;
      case 'unavailable':
        said.textContent = `The 3D road needs Godot: ${status.reason}`;
        break;
      case 'failed':
        said.textContent = `The road cannot be drawn: ${status.reason}`;
        break;
      default:
        said.textContent = 'Loading the 3D road…';
    }
  },
  (interval, tick) => {
    const timer = window.setInterval(tick, interval);
    return () => window.clearInterval(timer);
  },
);
const stopRoute = await listen<{ title: string; route: string; terrain?: string }>(
  ROAD_WINDOW_EVENTS.route,
  ({ payload }) => {
    document.title = `ridrs – ${payload.title}`;
    void view.start(
      'route',
      { route: payload.route, ...(payload.terrain ? { terrain: payload.terrain } : {}) },
      true,
    );
  },
);
const stopTable = await listen<RoadTimetable>(ROAD_WINDOW_EVENTS.timetable, ({ payload }) => {
  const frame = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
  void view
    .timetable({ ...payload, segments: [...payload.segments], frame })
    .catch(() => undefined);
});
function keyDown(event: KeyboardEvent) {
  if (
    event.key.toLowerCase() === 'g' &&
    !event.repeat &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey
  ) {
    event.preventDefault();
    void emit(ROAD_WINDOW_EVENTS.close);
  }
}
document.addEventListener('keydown', keyDown);
window.addEventListener(
  'pagehide',
  () => {
    document.removeEventListener('keydown', keyDown);
    stopRoute();
    stopTable();
    view.dispose();
  },
  { once: true },
);
await emit(ROAD_WINDOW_EVENTS.ready);
