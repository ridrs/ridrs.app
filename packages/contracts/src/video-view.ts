// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineService } from './services.ts';

/*
 * The native video layer of a route's video (ADR 0144): a layer below the web view that decodes
 * the samples the video world sends and shows each frame when its timebase, set from the video
 * world's timetable, reaches the frame's time. App calls beside the bus (rule 13): a replay
 * redraws from the presented state.
 */

const done = z.object({}).strict();

/** ISO/IEC 23091-2 (H.273) code points of a video's colour. */
const colourSchema = z
  .object({
    primaries: z.number().int(),
    transfer: z.number().int(),
    matrix: z.number().int(),
    fullRange: z.boolean(),
  })
  .strict();

const point = z.tuple([z.number(), z.number()]);

/** The display an HDR video was mastered on (SMPTE ST 2086): CIE 1931 xy and cd/m². */
const masteringSchema = z
  .object({
    red: point,
    green: point,
    blue: point,
    white: point,
    maxLuminance: z.number(),
    minLuminance: z.number(),
  })
  .strict();

/** An HDR video's light levels (CTA-861.3), cd/m². */
const contentLightSchema = z.object({ maxCll: z.number(), maxFall: z.number() }).strict();

/**
 * Opens the layer for a video: its codec (WebCodecs string), size, codec configuration, colour
 * and, for HDR, the display it was mastered on and its light levels.
 */
export const videoViewOpenService = defineService('world.video-view.open', {
  request: z
    .object({
      codec: z.string().min(1),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      description: z.instanceof(Uint8Array).optional(),
      colour: colourSchema.optional(),
      mastering: masteringSchema.optional(),
      contentLight: contentLightSchema.optional(),
    })
    .strict(),
  response: done,
});

/** Samples in decoding order, in one buffer: their times (s), key flags and sizes. */
export const videoViewSamplesService = defineService('world.video-view.samples', {
  request: z
    .object({
      times: z.instanceof(Float64Array),
      keys: z.instanceof(Uint8Array),
      sizes: z.instanceof(Uint32Array),
      data: z.instanceof(Uint8Array),
    })
    .strict()
    .refine(
      ({ times, keys, sizes }) => times.length === keys.length && times.length === sizes.length,
      {
        message: 'times, keys and sizes must have one entry per sample',
      },
    ),
  response: done,
});

const segmentSchema = z
  .object({ from: z.number(), time: z.number(), rate: z.number().nonnegative() })
  .strict();

/**
 * The video time over display time (the page's clock, ms) up to `to`, sent at `sent`, and where
 * the video world's area is in the page (CSS px from the top left of the window's content).
 */
export const videoViewTimetableService = defineService('world.video-view.timetable', {
  request: z
    .object({
      sent: z.number(),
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

/** Drops every sample the layer holds: the next samples start at a keyframe. */
export const videoViewFlushService = defineService('world.video-view.flush', {
  request: done,
  response: done,
});

/** Takes the layer away. */
export const videoViewCloseService = defineService('world.video-view.close', {
  request: done,
  response: done,
});

const videoViewSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('unavailable'), reason: z.string() }).strict(),
  z.object({ status: z.literal('idle') }).strict(),
  z.object({ status: z.literal('shown'), frames: z.number().int().nonnegative() }).strict(),
  z.object({ status: z.literal('failed'), reason: z.string() }).strict(),
]);

export type VideoView = z.infer<typeof videoViewSchema>;

/** The native video layer (key `view`): unavailable, idle, showing the video, or failed. */
export const videoViewState = defineState('world.video-view', videoViewSchema);
