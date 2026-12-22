// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { audioArgs, catalogSongs, downloadProgress, songCues, songTiming } from './catalog.ts';

describe('the catalog of ridrs Workouts', () => {
  it('lists complete tabatas by their song', () => {
    const songs = catalogSongs({
      videos: [
        {
          id: '-Fp_QascQmM',
          title: 'TABATA SONGS - "Run"',
          song: 'Run',
          channel: 'Tabata Songs',
          durationSec: 249,
          bpm: 119,
          rounds: 8,
          workSec: 20,
          restSec: 10,
        },
        { id: 'not-an-id', durationSec: 249, rounds: 8, workSec: 20, restSec: 10 },
        { id: 'blz5YH6KfI4', durationSec: 249, rounds: 8, workSec: 20 },
      ],
    });
    expect(songs).toEqual([
      {
        videoId: '-Fp_QascQmM',
        title: 'Run',
        channel: 'Tabata Songs',
        durationSeconds: 249,
        bpm: 119,
        rounds: 8,
        workSeconds: 20,
        restSeconds: 10,
      },
    ]);
    expect(catalogSongs(null)).toEqual([]);
  });

  it('times a song by its first work interval and its measured pattern', () => {
    expect(
      songTiming({
        durationSec: 249,
        pattern: { rounds: 8, workSec: 20.022, restSec: 9.963 },
        intervals: [
          { type: 'warmup', startSec: 0, endSec: 10.422 },
          { type: 'work', startSec: 10.422, endSec: 30.444 },
          { type: 'recovery', startSec: 30.444, endSec: 40.407 },
        ],
      }),
    ).toMatchObject({
      leadInSeconds: 10.422,
      rounds: 8,
      workSeconds: 20.022,
      restSeconds: 9.963,
      durationSeconds: 249,
    });
    expect(songTiming({ durationSec: 249, intervals: [] })).toBeUndefined();
  });

  it('reads the progress of yt-dlp and asks it for an MP3', () => {
    expect(downloadProgress('[download]  42.5% of 3.81MiB at 1.2MiB/s ETA 00:02')).toBe(0.425);
    expect(downloadProgress('[ExtractAudio] Destination: x.mp3')).toBeUndefined();
    expect(audioArgs('-Fp_QascQmM', '/m/x')).toContain('mp3');
    expect(audioArgs('-Fp_QascQmM', '/m/x').at(-1)).toBe(
      'https://www.youtube.com/watch?v=-Fp_QascQmM',
    );
  });
});

describe('the texts of a song', () => {
  const cues = songCues({
    intervals: [
      { type: 'warmup', startSec: 0 },
      { type: 'work', startSec: 9.39 },
      { type: 'recovery', startSec: 29.47 },
    ],
    countdowns: [
      {
        targetSec: 9.39,
        points: [
          { timeSec: 7.514, label: '3' },
          { timeSec: 8.139, label: '2' },
          { timeSec: 8.764, label: '1' },
        ],
      },
    ],
    textEvents: [
      { timeSec: 1.3, endSec: 3.26, text: 'Welcome to Tabata', kind: 'intro' },
      { timeSec: 9.4, endSec: 11, text: 'Round 1', kind: 'round' },
    ],
  });

  it('counts, says GO and REST where intervals begin, and shouts in between', () => {
    expect(cues.map((cue) => cue.text)).toEqual([
      'Welcome to Tabata',
      '3',
      '2',
      '1',
      'GO',
      'Round 1',
      'REST',
    ]);
  });
});
