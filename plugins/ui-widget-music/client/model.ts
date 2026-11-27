// SPDX-License-Identifier: AGPL-3.0-or-later

import type { MusicCue } from '@ridrs/contracts';

/** The cue on at `seconds` of the song: the last one begun that has not ended. */
export function cueAt(cues: readonly MusicCue[], seconds: number): MusicCue | undefined {
  let found: MusicCue | undefined;
  for (const cue of cues) {
    if (cue.startSeconds > seconds) break;
    if (seconds < cue.endSeconds) found = cue;
  }
  return found;
}

/** A song of the workout's timeline as it should be heard at a moment. */
export interface SongMoment {
  /** Its index in the timeline's songs. */
  readonly index: number;
  /** s into the song where it should be now; negative while it is still to come. */
  readonly position: number;
  /** Whether it should be playing: from its start until it has played to its end. */
  readonly playing: boolean;
}

/** How long before its start a song is made ready, so that it plays at once. */
export const SONG_PREPARE_SECONDS = 20;

/**
 * The song a workout's moment `seconds` hears (its own lead-in before its repeat starts it), or
 * the one about to come; none between songs. A song without a known length ends with its repeat.
 */
export function songAt(
  music: readonly {
    readonly startSeconds: number;
    readonly songOffsetSeconds: number;
    readonly repeatEndSeconds: number;
    readonly music: { readonly durationSeconds?: number };
  }[],
  seconds: number,
): SongMoment | undefined {
  for (const [index, song] of music.entries()) {
    const end =
      song.music.durationSeconds === undefined
        ? song.repeatEndSeconds
        : song.startSeconds + song.music.durationSeconds - song.songOffsetSeconds;
    if (seconds >= end) continue;
    if (seconds < song.startSeconds - SONG_PREPARE_SECONDS) return undefined;
    const position = seconds - song.startSeconds + song.songOffsetSeconds;
    return { index, position, playing: seconds >= song.startSeconds };
  }
  return undefined;
}

/** Where the workout stands, in s with fractions, from the step's start and the ride's clock. */
export function workoutSeconds(input: {
  readonly stepStartSeconds: number;
  readonly now: number;
  readonly stepStartedAt: number;
  readonly pausedAt: number | undefined;
  readonly pausedMs: number;
}): number {
  const at = input.pausedAt ?? input.now;
  return input.stepStartSeconds + Math.max(0, (at - input.stepStartedAt - input.pausedMs) / 1000);
}
