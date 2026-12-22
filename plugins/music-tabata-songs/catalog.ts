// SPDX-License-Identifier: AGPL-3.0-or-later

import type { MusicCue, MusicSong } from '@ridrs/contracts';

/** ridrs Workouts (web/workouts): its catalog and one file per video with the measured timeline. */
/** A dev server may point the app at a local build of ridrs Workouts (`VITE_RIDRS_WORKOUTS`). */
const override = (import.meta as { env?: Record<string, string | undefined> }).env
  ?.VITE_RIDRS_WORKOUTS;
export const WORKOUTS = override ?? 'https://ridrs.app/workouts/';
export const CATALOG_URL = new URL('catalog.json', WORKOUTS).href;
export const timelineUrl = (videoId: string) =>
  new URL(`v/${encodeURIComponent(videoId)}.json`, WORKOUTS).href;

const ID = /^[\w-]{11}$/;
const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** The songs of a catalog, without its audio; entries that are not a complete tabata are left out. */
export function catalogSongs(body: unknown): Omit<MusicSong, 'audio'>[] {
  const videos = (body as { videos?: unknown } | null)?.videos;
  if (!Array.isArray(videos)) return [];
  return videos.flatMap((video: Record<string, unknown>) => {
    const { id, song, title, channel, durationSec, bpm, rounds, workSec, restSec } = video;
    if (typeof id !== 'string' || !ID.test(id)) return [];
    if (!positive(durationSec) || !positive(rounds) || !positive(workSec) || !positive(restSec))
      return [];
    const name =
      typeof song === 'string' && song ? song : typeof title === 'string' && title ? title : id;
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
  readonly cues: readonly MusicCue[];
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
      (each) =>
        each.type === type && typeof each.startSec === 'number' && typeof each.endSec === 'number',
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
    cues: songCues(body),
  };
}

const CUE_KINDS = new Set<MusicCue['kind']>(['intro', 'round', 'callout']);
const INTERVAL_CUES: Record<string, { text: string; kind: MusicCue['kind'] }> = {
  work: { text: 'GO', kind: 'work' },
  recovery: { text: 'REST', kind: 'recovery' },
  cooldown: { text: 'DONE', kind: 'cooldown' },
};
/** s a count shows, at most until the next one; s GO, REST and DONE show. */
const COUNT_HOLD = 0.55;
const CUE_HOLD = 1.2;

const num = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * The texts a song says, as ridrs Workouts shows them (web/workouts, `overlayEvents`): each spoken
 * count from its own number up to the interval it counts into, GO / REST / DONE where an interval
 * begins, and the coach's shouts while no count or cue is on, each for at least 1.1 s.
 */
export function songCues(body: unknown): MusicCue[] {
  const file = (body ?? {}) as {
    intervals?: { type?: unknown; startSec?: unknown }[];
    countdowns?: {
      targetSec?: unknown;
      points?: { timeSec?: unknown; label?: unknown; count?: unknown }[];
    }[];
    textEvents?: { timeSec?: unknown; endSec?: unknown; text?: unknown; kind?: unknown }[];
  };
  const hard: MusicCue[] = [];
  for (const countdown of file.countdowns ?? []) {
    if (!num(countdown.targetSec)) continue;
    const target = countdown.targetSec;
    const points = (countdown.points ?? [])
      .filter(
        (p) =>
          num(p.timeSec) &&
          p.timeSec < target - 1e-6 &&
          (p.count === undefined || (num(p.count) && p.count > 0)),
      )
      .sort((a, b) => (a.timeSec as number) - (b.timeSec as number));
    points.forEach((point, i) => {
      const start = point.timeSec as number;
      const next = (points[i + 1]?.timeSec as number | undefined) ?? target;
      const text = String(point.label ?? point.count ?? '');
      if (text)
        hard.push({
          startSeconds: start,
          endSeconds: Math.min(start + COUNT_HOLD, next),
          text,
          kind: 'count',
        });
    });
  }
  for (const interval of file.intervals ?? []) {
    const cue = typeof interval.type === 'string' ? INTERVAL_CUES[interval.type] : undefined;
    if (cue && num(interval.startSec) && interval.startSec > 0)
      hard.push({
        startSeconds: interval.startSec,
        endSeconds: interval.startSec + CUE_HOLD,
        ...cue,
      });
  }
  hard.sort((a, b) => a.startSeconds - b.startSeconds);

  const texts = (file.textEvents ?? [])
    .filter((t) => num(t.timeSec) && typeof t.text === 'string' && t.text)
    .sort((a, b) => (a.timeSec as number) - (b.timeSec as number));
  const shouts: MusicCue[] = [];
  texts.forEach((said, i) => {
    let start = said.timeSec as number;
    const on = hard.find(
      (h) => h.kind !== 'count' && start >= h.startSeconds - 0.05 && start < h.startSeconds + 0.75,
    );
    if (on) start = on.startSeconds + 0.75;
    let end = Math.max(start + 1.1, num(said.endSec) ? said.endSec : start + 1.5);
    const next = texts[i + 1]?.timeSec as number | undefined;
    if (next !== undefined && next < end) end = next;
    const cut = hard.find((h) => h.startSeconds > start + 0.15 && h.startSeconds < end);
    if (cut) end = cut.startSeconds;
    const kind = CUE_KINDS.has(said.kind as MusicCue['kind'])
      ? (said.kind as MusicCue['kind'])
      : 'callout';
    if (end - start >= 0.35)
      shouts.push({ startSeconds: start, endSeconds: end, text: said.text as string, kind });
  });
  return [...hard, ...shouts].sort((a, b) => a.startSeconds - b.startSeconds);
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
