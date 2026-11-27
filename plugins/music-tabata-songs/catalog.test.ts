// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { audioArgs, catalogSongs, downloadProgress, songTiming } from './catalog.ts';

describe('the catalog of ridrs Workouts', () => {
  it('lists complete tabatas by their song', () => {
    const songs = catalogSongs({
      videos: [
        { id: '-Fp_QascQmM', title: 'TABATA SONGS - "Run"', song: 'Run', channel: 'Tabata Songs', durationSec: 249, bpm: 119, rounds: 8, workSec: 20, restSec: 10 },
        { id: 'not-an-id', durationSec: 249, rounds: 8, workSec: 20, restSec: 10 },
        { id: 'blz5YH6KfI4', durationSec: 249, rounds: 8, workSec: 20 },
      ],
    });
    expect(songs).toEqual([
      { videoId: '-Fp_QascQmM', title: 'Run', channel: 'Tabata Songs', durationSeconds: 249, bpm: 119, rounds: 8, workSeconds: 20, restSeconds: 10 },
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
    ).toEqual({ leadInSeconds: 10.422, rounds: 8, workSeconds: 20.022, restSeconds: 9.963, durationSeconds: 249 });
    expect(songTiming({ durationSec: 249, intervals: [] })).toBeUndefined();
  });

  it('reads the progress of yt-dlp and asks it for an MP3', () => {
    expect(downloadProgress('[download]  42.5% of 3.81MiB at 1.2MiB/s ETA 00:02')).toBe(0.425);
    expect(downloadProgress('[ExtractAudio] Destination: x.mp3')).toBeUndefined();
    expect(audioArgs('-Fp_QascQmM', '/m/x')).toContain('mp3');
    expect(audioArgs('-Fp_QascQmM', '/m/x').at(-1)).toBe('https://www.youtube.com/watch?v=-Fp_QascQmM');
  });
});
