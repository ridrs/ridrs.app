// SPDX-License-Identifier: AGPL-3.0-or-later

import type { MusicSong } from '@ridrs/contracts';

/** ridrs Workouts (web/workouts): its catalog and one file per video with the measured timeline. */
export const WORKOUTS = 'https://ridrs.app/workouts/';
export const CATALOG_URL = new URL('catalog.json', WORKOUTS).href;
export const timelineUrl = (videoId: string) => new URL(`v/${encodeURIComponent(videoId)}.json`, WORKOUTS).href;

const ID = /^[\w-]{11}$/;
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** The songs of a catalog, without its audio; entries that are not a complete tabata are left out. */
export function catalogSongs(body: unknown): Omit<MusicSong, 'audio'>[] {
  const videos = (body as { videos?: unknown } | null)?.videos;
  if (!Array.isArray(videos)) return [];
  return videos.flatMap((video: Record<string, unknown>) => {
    const { id, song, title, channel, durationSec, bpm, rounds, workSec, restSec } = video;
    if (typeof id !== 'string' || !ID.test(id)) return [];
    if (!positive(durationSec) || !positive(rounds) || !positive(workSec) || !positive(restSec)) return [];
    const name = typeof song === 'string' && song ? song : typeof title === 'string' && title ? title : id;
    return [
      {
        videoId: id,
        title: name,
        ...(typeof channel === 'string' ? { channel } : {}),
        durationSeconds: durationSec,
        ...(positive(bpm) ? { bpm } : {}),
        rounds: Math.round(rounds),
        workSeconds: workSec,
        restSeconds: restSec,
      },
    ];
  });
}

export interface SongTiming {
  readonly leadInSeconds: number;
  readonly rounds: number;
  readonly workSeconds: number;
  readonly restSeconds: number;
  readonly durationSeconds: number;
}

const ms = (seconds: number) => Math.round(seconds * 1000) / 1000;

/**
 * The timing of one video's file: the lead-in is the start of its first work interval; work and
 * rest are the measured pattern (never a fixed 20/10 grid), else the mean of its intervals.
 */
export function songTiming(body: unknown): SongTiming | undefined {
  const file = body as {
    durationSec?: unknown;
    pattern?: { rounds?: unknown; workSec?: unknown; restSec?: unknown };
    intervals?: { type?: unknown; startSec?: unknown; endSec?: unknown }[];
  } | null;
  if (!file || !Array.isArray(file.intervals)) return undefined;
  const span = (type: string) =>
    (file.intervals ?? []).filter(
      (each) => each.type === type && typeof each.startSec === 'number' && typeof each.endSec === 'number',
    ) as { startSec: number; endSec: number }[];
  const works = span('work');
  const rests = span('recovery');
  const first = works[0];
  if (!first || !positive(file.durationSec)) return undefined;
  const mean = (list: { startSec: number; endSec: number }[]) =>
    list.reduce((sum, each) => sum + each.endSec - each.startSec, 0) / list.length;
  const pattern = file.pattern ?? {};
  const workSeconds = positive(pattern.workSec) ? pattern.workSec : mean(works);
  const restSeconds = positive(pattern.restSec) ? pattern.restSec : rests.length ? mean(rests) : 10;
  return {
    leadInSeconds: ms(first.startSec),
    rounds: positive(pattern.rounds) ? Math.round(pattern.rounds) : works.length,
    workSeconds: ms(workSeconds),
    restSeconds: ms(restSeconds),
    durationSeconds: file.durationSec,
  };
}

/** yt-dlp's progress of a line such as `[download]  42.3% of 3.81MiB at …`, as 0–1. */
export function downloadProgress(line: string): number | undefined {
  const found = /^\[download\]\s+(\d+(?:\.\d+)?)%/.exec(line.trim());
  return found ? Math.min(1, Number(found[1]) / 100) : undefined;
}

/** The arguments for yt-dlp to save a video's audio as an MP3 at `output` (an absolute path without extension). */
export function audioArgs(videoId: string, output: string): string[] {
  return [
    '--no-playlist',
    '--newline',
    '--extract-audio',
    '--audio-format',
    'mp3',
    '--audio-quality',
    '5',
    '--output',
    `${output}.%(ext)s`,
    `https://www.youtube.com/watch?v=${videoId}`,
  ];
}
