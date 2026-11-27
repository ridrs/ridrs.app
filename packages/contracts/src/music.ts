// SPDX-License-Identifier: AGPL-3.0-or-later

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineEvent } from './events.ts';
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
 * A text the song says, in s of the song: a spoken count ("3"), a cue where an interval begins
 * (GO, REST, DONE) or a shout of the coach ("Round 2", "Halfway there").
 */
export const musicCueSchema = z
  .object({
    startSeconds: z.number().nonnegative(),
    endSeconds: z.number().nonnegative(),
    text: z.string().min(1),
    kind: z.enum(['count', 'work', 'recovery', 'cooldown', 'intro', 'round', 'callout']),
  })
  .strict();
export type MusicCue = z.infer<typeof musicCueSchema>;

/**
 * The song's timeline as measured: how long it plays before its first work interval, the
 * lengths of work and rest, and the texts it says. Read from the catalog on demand.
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
      cues: z.array(musicCueSchema),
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

const songPositionSchema = z
  .object({
    videoId: musicSongSchema.shape.videoId,
    /** s into the song: the start of an interval of it. */
    seconds: z.number().nonnegative(),
    /** When the song will play `seconds`: ms of the ride's clock (epoch ms of the host clock). */
    at: z.number(),
  })
  .strict();

/**
 * A forecast of the song of a tabata, raw (ADR 0115): its player says ahead when the song will
 * reach the start of its next interval. The music leads, so the player of the song acts as a
 * sensor; a driver hands the forecast to the ride as an input.
 */
export const uiMusicObservedEvent = defineEvent('ui.music-observed', songPositionSchema);

/**
 * When the song of a tabata reaches the start of an interval: an input of the ride. The workout
 * plans its step change for that time (ADR 0115).
 */
export const musicPositionEvent = defineEvent('music.position', songPositionSchema);
export type MusicPosition = z.infer<typeof songPositionSchema>;
