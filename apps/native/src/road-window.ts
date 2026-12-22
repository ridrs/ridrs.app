// SPDX-License-Identifier: AGPL-3.0-or-later

import { ROAD_WINDOW_EVENTS, type RoadWindowTimetable as RoadTimetable } from '@ridrs/contracts';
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

/** What the app says about this window's Godot (apps/native/src-tauri/src/godot_view.rs). */
interface Status {
  readonly state: 'idle' | 'starting' | 'shown' | 'failed';
  readonly reason?: string;
}

/** ms between the questions to the app while Godot starts or shows the road. */
const STATUS_MS = 500;

let generation = 0;
let started = false;

/** Says what Godot does until its picture is in; then the page is clear. */
async function watch(run: number): Promise<void> {
  if (run !== generation) return;
  const status = await invoke<Status>('godot_view_status').catch(() => undefined);
  if (run !== generation) return;
  if (status?.state === 'shown') {
    said.textContent = '';
    document.body.style.background = 'transparent';
  } else if (status?.state === 'failed') {
    said.textContent = `The road cannot be drawn: ${status.reason ?? 'Godot stopped'}`;
    document.body.style.background = '';
  } else if (status?.state === 'starting') {
    said.textContent = 'Loading the 3D road…';
  }
  if (started) setTimeout(() => watch(run), STATUS_MS);
}

await listen<{ title: string; route: string; terrain?: string }>(
  ROAD_WINDOW_EVENTS.route,
  async ({ payload }) => {
    const run = ++generation;
    started = false;
    document.title = `ridrs – ${payload.title}`;
    try {
      await invoke('godot_view_available');
      if (run !== generation) return;
    } catch (error) {
      if (run !== generation) return;
      said.textContent = `The 3D road needs Godot: ${String(error)}`;
      return;
    }
    try {
      const files = {
        route: payload.route,
        ...(payload.terrain ? { terrain: payload.terrain } : {}),
      };
      await invoke('godot_view_start', { scene: 'route', files });
      if (run !== generation) return;
      said.textContent = 'Loading the 3D road…';
      started = true;
      void watch(run);
    } catch (error) {
      if (run !== generation) return;
      said.textContent = `The road cannot be drawn: ${String(error)}`;
    }
  },
);
await listen<RoadTimetable>(ROAD_WINDOW_EVENTS.timetable, ({ payload }) => {
  if (!started) return;
  const frame = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
  void invoke('godot_view_timetable', { segments: payload.segments, to: payload.to, frame }).catch(
    () => undefined,
  );
});
// G here closes the window, as G in the main window does.
document.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() === 'g' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    void emit(ROAD_WINDOW_EVENTS.close);
  }
});
await emit(ROAD_WINDOW_EVENTS.ready);
