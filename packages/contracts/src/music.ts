// SPDX-License-Identifier: AGPL-3.0-or-later

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineService } from './services.ts';

/**
 * Where a song's audio is: only on YouTube (`none`), on its way onto the device, there as an MP3
 * (`ready`, with the URL the UI plays it from), or failed. `downloadable` says whether a download
 * can start: the device has yt-dlp, granted to the installed YouTube downloader (ADR 0106).
 */
export const musicAudioSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('none'), downloadable: z.boolean() }).strict(),
  z
    .object({ state: z.literal('fetching'), progress: z.number().min(0).max(1).optional() })
    .strict(),
  z.object({ state: z.literal('ready'), url: z.string().min(1) }).strict(),
  z.object({ state: z.literal('failed'), reason: z.string(), downloadable: z.boolean() }).strict(),
]);
export type MusicAudio = z.infer<typeof musicAudioSchema>;

/**
 * A song of the public catalog of ridrs Workouts (ridrs.app/workouts): a tabata on YouTube with
 * its measured pattern. Keyed by its YouTube id. Only ids and timings are published, never audio.
 */
export const musicSongSchema = z
  .object({
    videoId: z.string().regex(/^[\w-]{11}$/),
    /** The song, e.g. "Run". */
    title: z.string().min(1),
    /** The YouTube channel. */
    channel: z.string().optional(),
    durationSeconds: z.number().positive(),
    bpm: z.number().positive().optional(),
    rounds: z.number().int().positive(),
    workSeconds: z.number().positive(),
    restSeconds: z.number().positive(),
    audio: musicAudioSchema,
  })
  .strict();
export type MusicSong = z.infer<typeof musicSongSchema>;

export const musicSongState = defineState('music.song', musicSongSchema);

const songKey = z.object({ key: musicSongSchema.shape.videoId }).strict();

/**
 * The song's timeline as measured: how long it plays before its first work interval, and the
 * lengths of work and rest. Read from the catalog on demand.
 */
export const musicSongTimingService = defineService('music.song-timing', {
  request: songKey,
  response: z
    .object({
      leadInSeconds: z.number().nonnegative(),
      rounds: z.number().int().positive(),
      workSeconds: z.number().positive(),
      restSeconds: z.number().positive(),
      durationSeconds: z.number().positive(),
    })
    .strict(),
  keyedBy: musicSongState,
});

/**
 * Downloads a song as an MP3 where the device can (`downloadable`); answered once the download
 * started, its progress and outcome are the song's state. A song `ready` or `fetching` stays.
 */
export const musicSongFetchService = defineService('music.song-fetch', {
  request: songKey,
  response: z.object({}).strict(),
  keyedBy: musicSongState,
});
