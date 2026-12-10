// SPDX-License-Identifier: AGPL-3.0-or-later

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineService } from './services.ts';

/*
 * The road window (ADR 0162): a second window of the app that shows a GPX route's road in 3D at
 * the rider's distance, beside the route world's video. App calls beside the bus (rule 13): it
 * only shows what the route world presents, and a replay knows nothing of it.
 */

const done = z.object({}).strict();

/**
 * Opens the window for a route: its title, the URL of its GPX in the media storage and, where the
 * route has one, of its terrain file (ADR 0163) and, where it has one beside its terrain, of its
 * world file (ADR 0168); Godot under the window reads them itself (ADR 0166). A window already open shows the new route.
 */
export const roadWindowOpenService = defineService('world.road-window.open', {
  request: z
    .object({
      title: z.string(),
      route: z.string().min(1),
      terrain: z.string().optional(),
      world: z.string().optional(),
    })
    .strict(),
  response: done,
});

const segmentSchema = z
  .object({ from: z.number(), distance: z.number(), rate: z.number() })
  .strict();

/**
 * The rider's distance on the route (m) over the display's time up to `to`: from each segment's
 * `from` on, its `distance` growing at `rate` m/s. Times are ms since the Unix epoch
 * (`performance.timeOrigin + performance.now()`), the one clock both windows share. Beyond `to`
 * the window holds the distance there, as the presentation holds its last sample.
 */
export const roadWindowTimetableService = defineService('world.road-window.timetable', {
  request: z.object({ segments: z.array(segmentSchema).min(1), to: z.number() }).strict(),
  response: done,
});

/** Closes the window. */
export const roadWindowCloseService = defineService('world.road-window.close', {
  request: done,
  response: done,
});

const roadWindowSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('unavailable'), reason: z.string() }).strict(),
  z.object({ status: z.literal('closed') }).strict(),
  z.object({ status: z.literal('open') }).strict(),
]);

export type RoadWindowStatus = z.infer<typeof roadWindowSchema>;

export type RoadWindowTimetable = z.infer<typeof roadWindowTimetableService.request>;

/** The road window (key `window`): unavailable with a reason, closed, or open. */
export const roadWindowState = defineState('world.road-window', roadWindowSchema);

/**
 * The Tauri events between the app's main window and its road window (ADR 0162), and the road
 * window's label. Shared by the provider `world-road-window-tauri` and the road window's page in the native app.
 */
export const ROAD_WINDOW_LABEL = 'road';

export const ROAD_WINDOW_EVENTS = Object.freeze({
  /** The road window listens: it asks for the route (also after a reload). */
  ready: 'road-window:ready',
  /** To the road window: `{ title, route, terrain?, world? }`. */
  route: 'road-window:route',
  /** To the road window: a `world.road-window.timetable` request. */
  timetable: 'road-window:timetable',
  /** From the road window: G pressed in it, the rider wants it closed. */
  close: 'road-window:close',
});

/**
 * The rider's distance (m) a timetable gives at `time` (epoch ms): before its first segment that
 * segment's start, beyond its end the distance at its end, as the presentation holds its last
 * sample.
 */
export function roadWindowDistanceAt(table: RoadWindowTimetable, time: number): number {
  const { segments } = table;
  let index = segments.length - 1;
  while (index > 0 && (segments[index]?.from ?? 0) > time) index -= 1;
  const segment = segments[index];
  if (!segment) return 0;
  const at = Math.min(Math.max(time, segment.from), table.to);
  return segment.distance + (segment.rate * (at - segment.from)) / 1000;
}
