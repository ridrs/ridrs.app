// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { cueAt, songAt, workoutSeconds } from './model.ts';

describe('the song of a tabata', () => {
  const songs = [
    {
      startSeconds: 590,
      songOffsetSeconds: 0,
      repeatEndSeconds: 830,
      music: { durationSeconds: 249 },
    },
  ];

  it('is made ready before its start and plays from its lead-in', () => {
    expect(songAt(songs, 560)).toBeUndefined();
    expect(songAt(songs, 575)).toEqual({ index: 0, position: -15, playing: false });
    expect(songAt(songs, 600)).toEqual({ index: 0, position: 10, playing: true });
  });

  it('plays to its own end, past its repeat', () => {
    expect(songAt(songs, 835)?.playing).toBe(true);
    expect(songAt(songs, 839)).toBeUndefined();
  });

  it('counts the workout in seconds with fractions, without its pauses', () => {
    expect(
      workoutSeconds({
        stepStartSeconds: 600,
        now: 12_500,
        stepStartedAt: 10_000,
        pausedAt: undefined,
        pausedMs: 1000,
      }),
    ).toBe(601.5);
    expect(
      workoutSeconds({
        stepStartSeconds: 600,
        now: 99_000,
        stepStartedAt: 10_000,
        pausedAt: 11_000,
        pausedMs: 0,
      }),
    ).toBe(601);
  });

  it('shows the text the song says at a moment', () => {
    const cues = [
      { startSeconds: 7.5, endSeconds: 8.05, text: '3', kind: 'count' as const },
      { startSeconds: 9.4, endSeconds: 10.6, text: 'GO', kind: 'work' as const },
    ];
    expect(cueAt(cues, 7.8)?.text).toBe('3');
    expect(cueAt(cues, 9)).toBeUndefined();
    expect(cueAt(cues, 10)?.text).toBe('GO');
  });
});
