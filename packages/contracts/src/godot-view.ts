// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineService } from './services.ts';

/*
 * A scene drawn natively by Godot under the web view (ADR 0166, after ADR 0100): the route's 3D
 * scenery (brief 22). App calls beside the bus (rule 13): Godot only draws what a world presents,
 * and a replay knows nothing of it. Without the state's key there is no provider (another
 * platform, the headless app).
 */

const done = z.object({}).strict();

/**
 * The view (key `GODOT_VIEW_KEY`):
 * - `unavailable`: the provider is there, but not Godot or its project, and says why.
 * - `idle`: ready to start a scene.
 * - `starting`: Godot builds the scene; its picture is not in the window yet.
 * - `shown`: its picture is in the window, under the page; the world leaves its area transparent.
 * - `failed`: Godot could not start or stopped, and says why.
 */
export const godotViewSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unavailable'), reason: z.string().min(1) }).strict(),
  z.object({ state: z.literal('idle') }).strict(),
  z.object({ state: z.literal('starting'), scene: z.string().min(1) }).strict(),
  z.object({ state: z.literal('shown'), scene: z.string().min(1) }).strict(),
  z
    .object({ state: z.literal('failed'), scene: z.string().min(1), reason: z.string().min(1) })
    .strict(),
]);

export type GodotView = z.infer<typeof godotViewSchema>;

/** The one key of `world.godot-view`: the main window shows one scene at a time. */
export const GODOT_VIEW_KEY = 'view';

export const godotViewState = defineState('world.godot-view', godotViewSchema);

/**
 * Starts Godot with a scene of its project and the files it reads, by their URLs in the media
 * storage (the app gives Godot their paths): for the scene `route`, `route` is the route's GPX
 * and `terrain` its terrain file (ADR 0163), if it has one, and `world` its world file (ADR 0168),
 * if it has one beside its terrain. Answers once Godot is started; the
 * picture follows when the state says `shown`. A scene already running is stopped first.
 */
export const godotViewStartService = defineService('world.godot-view.start', {
  request: z
    .object({
      scene: z.literal('route'),
      files: z
        .object({
          route: z.string().min(1),
          terrain: z.string().min(1).optional(),
          world: z.string().min(1).optional(),
        })
        .strict(),
    })
    .strict(),
  response: done,
});

const segmentSchema = z
  .object({ from: z.number(), distance: z.number(), rate: z.number() })
  .strict();

/**
 * The rider's distance on the route (m) over the display's time up to `to`, as the road window
 * gets it (ADR 0162): from each segment's `from` on, its `distance` growing at `rate` m/s; times
 * in ms since the Unix epoch. And where the world's area lies in the window, in CSS px: Godot's
 * picture fills it.
 */
export const godotViewTimetableService = defineService('world.godot-view.timetable', {
  request: z
    .object({
      segments: z.array(segmentSchema).min(1),
      to: z.number(),
      frame: z
        .object({
          x: z.number(),
          y: z.number(),
          width: z.number().nonnegative(),
          height: z.number().nonnegative(),
        })
        .strict(),
    })
    .strict(),
  response: done,
});

export type GodotViewTimetable = z.infer<typeof godotViewTimetableService.request>;

/** Stops Godot and takes its picture out of the window; the state is `idle` again. */
export const godotViewStopService = defineService('world.godot-view.stop', {
  request: done,
  response: done,
});
