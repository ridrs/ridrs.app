// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  roadWindowDistanceAt as distanceAt,
  ROAD_WINDOW_EVENTS,
  type RoadWindowTimetable as RoadTimetable,
} from '@ridrs/contracts';
import { buildTrack } from '@ridrs/ride';
import { createRoadView, type RoadView, Terrain } from '@ridrs/road-view';
import { emit, listen } from '@tauri-apps/api/event';

/*
 * The road window's page (ADR 0162): the route's road in 3D at the rider's distance, beside the
 * video in the main window. It gets the route once and, with every physics batch, the distance
 * over the display's time (epoch ms, the clock both windows share); it draws with its own frames
 * and holds where the timetable ends, as the presentation does. Where the route has a terrain
 * file (ADR 0163) it reads it from the URL it is given, as the route world does.
 */

const canvas = document.getElementById('road') as HTMLCanvasElement;
const said = document.getElementById('said') as HTMLParagraphElement;
let view: RoadView | undefined;
let table: RoadTimetable | undefined;

const now = () => performance.timeOrigin + performance.now();

function draw() {
  if (view) view.draw(table ? distanceAt(table, now()) : 0);
  requestAnimationFrame(draw);
}

/** The route's terrain; none where it has none or it cannot be read: the road runs on the plain. */
async function terrainOf(url: string | undefined): Promise<Terrain | undefined> {
  if (!url) return undefined;
  try {
    return await Terrain.open(url);
  } catch {
    return undefined;
  }
}

/** Counts the routes asked for: a route that came while a terrain was read replaces it. */
let asked = 0;

await listen<{ title: string; points: [number, number, number][]; terrain?: string }>(
  ROAD_WINDOW_EVENTS.route,
  async ({ payload }) => {
    const mine = ++asked;
    const terrain = await terrainOf(payload.terrain);
    if (mine !== asked) return;
    view?.dispose();
    document.title = `ridrs – ${payload.title}`;
    const track = buildTrack(
      payload.points.map(([latitude, longitude, elevation]) => ({
        latitude,
        longitude,
        elevation,
        time: 0,
      })),
    );
    try {
      view = createRoadView(canvas, track, terrain);
      said.textContent = view ? '' : 'This system draws no WebGL 2: the road cannot be shown.';
    } catch (error) {
      view = undefined;
      said.textContent = `The road cannot be drawn: ${String(error)}`;
    }
  },
);
await listen<RoadTimetable>(ROAD_WINDOW_EVENTS.timetable, ({ payload }) => {
  table = payload;
});
// G here closes the window, as G in the main window does.
document.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() === 'g' && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    void emit(ROAD_WINDOW_EVENTS.close);
  }
});
await emit(ROAD_WINDOW_EVENTS.ready);
requestAnimationFrame(draw);
