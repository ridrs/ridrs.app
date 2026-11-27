// SPDX-License-Identifier: AGPL-3.0-or-later
// tabata-sync track (schema 1.x) → published catalog entry and per-video timeline. Pure, unit-tested.

export const MIN_CONFIDENCE = 0.8;
const TYPES = new Set(['warmup', 'work', 'recovery', 'cooldown']);
const r3 = (x) => Math.round(x * 1000) / 1000;

/** Why a track is not published, or null. */
export function validTrack(tr) {
  if (!/^[\w-]{11}$/.test(tr.youtubeId ?? '')) return 'no YouTube id';
  const w = tr.workout;
  if (!w?.detected) return 'no workout detected';
  if ((w.confidence ?? 0) < MIN_CONFIDENCE) return `confidence ${w.confidence}`;
  if (!Array.isArray(w.intervals) || !w.intervals.some((i) => i.type === 'work')) return 'no work intervals';
  if (w.intervals.some((i) => !TYPES.has(i.type) || !(i.endSec > i.startSec))) return 'bad interval';
  return null;
}

/** "Bad Habits (Tabata)" → song "Bad Habits"; the channel prefix and timer suffix of the YouTube title are dropped. */
export const songName = (tr) => (tr.songTitle || tr.title).replace(/\s*\(Tabata\)\s*/i, ' ').replace(/\s+/g, ' ').trim();

export function toCatalogEntry(tr) {
  const w = tr.workout;
  return {
    id: tr.youtubeId,
    title: tr.title,
    song: songName(tr),
    channel: tr.artist,
    durationSec: Math.round(tr.file?.durationSec ?? w.intervals.at(-1).endSec),
    bpm: tr.rhythm?.bpm ? Math.round(tr.rhythm.bpm) : null,
    rounds: w.rounds,
    workSec: Math.round(w.workSec),
    restSec: Math.round(w.restSec),
    confidence: r3(w.confidence),
  };
}

export function toVideoTimeline(tr) {
  const w = tr.workout;
  return {
    id: tr.youtubeId,
    ...toCatalogEntry(tr),
    pattern: { rounds: w.rounds, workSec: r3(w.workSec), restSec: r3(w.restSec) },
    intervals: w.intervals.map((i) => ({ type: i.type, startSec: r3(i.startSec), endSec: r3(i.endSec), round: i.round ?? null, confidence: r3(i.confidence ?? 1) })),
    countdowns: (w.countdowns ?? []).map((c) => ({
      into: c.into, round: c.round ?? null, targetSec: r3(c.targetSec),
      points: (c.points ?? [])
        .filter((p) => p.count === undefined || p.count > 0)
        .map((p) => ({ timeSec: r3(p.timeSec), label: String(p.label ?? p.count), source: p.source })),
    })),
    textEvents: (w.textEvents ?? []).map((e) => ({
      timeSec: r3(e.timeSec),
      endSec: r3(e.endSec),
      text: String(e.text),
      kind: e.kind,
      round: e.round ?? null,
    })),
  };
}
