// SPDX-License-Identifier: AGPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECIPES, recipeById, fittingRecipes, watts, resolveWorkout, stepIndexAt, roundCount, overlayEvents, eventAt } from '../site/lib/recipes.js';
import { validTrack, toCatalogEntry, toVideoTimeline, songName } from '../scripts/lib/convert.mjs';

const intervals = [
  { type: 'warmup', startSec: 0, endSec: 10 },
  { type: 'work', startSec: 10, endSec: 30, round: 1, confidence: 0.95 },
  { type: 'recovery', startSec: 30, endSec: 40, round: 1 },
  { type: 'work', startSec: 40, endSec: 60, round: 2 },
  { type: 'cooldown', startSec: 60, endSec: 70 },
];

test('Norwegian Tabata averages 115–120 % FTP over a 20/10 round', () => {
  const r = recipeById('norwegian');
  const avg = (r.work * 20 + r.recovery * 10) / 30;
  assert.ok(avg >= 1.15 && avg <= 1.20, String(avg));
});

test('Classic Tabata work stays below ~115 % of VO2max power (≈ 150 % FTP), far from the 170 % that allows only ~4 bouts', () => {
  assert.equal(recipeById('classic').work, 1.4);
});

test('watts round to 5 W', () => {
  assert.equal(watts(1.7, 263), 445);
  assert.equal(watts(0.5, 251), 125);
});

test('every recipe fits 20/10 and none fits 40/20', () => {
  assert.equal(fittingRecipes({ workSec: 20.1, restSec: 9.9 }).length, RECIPES.length);
  assert.equal(fittingRecipes({ workSec: 40, restSec: 20 }).length, 0);
});

test('unknown recipe id falls back to the first', () => {
  assert.equal(recipeById('nope').id, RECIPES[0].id);
});

test('resolveWorkout keeps the measured times and applies the recipe', () => {
  const steps = resolveWorkout([...intervals].reverse(), recipeById('classic'), 250);
  assert.deepEqual(steps.map((s) => s.startSec), [0, 10, 30, 40, 60]);
  assert.deepEqual(steps.map((s) => s.watts), [140, 350, 100, 350, 125]);
  assert.equal(roundCount(steps), 2);
});

test('stepIndexAt', () => {
  const steps = resolveWorkout(intervals, RECIPES[0]);
  assert.equal(stepIndexAt(steps, -1), -1);
  assert.equal(stepIndexAt(steps, 0), 0);
  assert.equal(stepIndexAt(steps, 29.9), 1);
  assert.equal(stepIndexAt(steps, 30), 2);
  assert.equal(stepIndexAt(steps, 999), 4);
});

test('overlay events: counts never overlap the next count, cue at the target', () => {
  const ev = overlayEvents([{ into: 'work', targetSec: 10, points: [{ timeSec: 9.4, label: '2' }, { timeSec: 8, label: '3' }, { timeSec: 9.8, label: '1' }] }]);
  assert.deepEqual(ev.map((e) => e.text), ['3', '2', '1', 'GO']);
  assert.ok(Math.abs(ev[1].endSec - 9.8) < 1e-9);
  assert.equal(eventAt(ev, 8.2).text, '3');
  assert.equal(eventAt(ev, 8.9), null);
  assert.equal(eventAt(ev, 10.5).text, 'GO');
  assert.equal(eventAt(ev, 12), null);
});

test('overlay events: includes coach shouts, emits GO/REST/DONE from intervals even without countdowns, and clamps before 3-count', () => {
  const ev = overlayEvents(
    [{ into: 'work', round: 2, targetSec: 40, points: [{ timeSec: 38.5, label: '3' }, { timeSec: 39.0, label: '2' }, { timeSec: 39.5, label: '1' }] }],
    {
      intervals,
      textEvents: [
        { timeSec: 1.5, endSec: 3.1, text: 'Welcome to Tabata', kind: 'intro' },
        { timeSec: 10.2, endSec: 12.2, text: 'Round 1', kind: 'round', round: 1 },
        { timeSec: 34.0, endSec: 39.0, text: 'Halfway there', kind: 'callout', round: 2 },
      ],
    },
  );
  // Work 1 at 10 s had no countdown -> still gets GO, then Round 1 after GO holds 0.75 s
  assert.equal(eventAt(ev, 2.0).text, 'Welcome to Tabata');
  assert.equal(eventAt(ev, 10.3).text, 'GO');
  assert.equal(eventAt(ev, 11.2).text, 'Round 1');
  assert.equal(eventAt(ev, 30.3).text, 'REST');
  // Halfway there is clamped before the 3-2-1 countdown starting at 38.5 s
  assert.equal(eventAt(ev, 35.0).text, 'Halfway there');
  assert.equal(eventAt(ev, 38.6).text, '3');
  assert.equal(eventAt(ev, 40.2).text, 'GO');
  assert.equal(eventAt(ev, 60.2).text, 'DONE');
});

const track = {
  youtubeId: 'blz5YH6KfI4', title: 'TABATA SONGS - "Bad Habits (Tabata)" w/ Tabata Timer', songTitle: 'Bad Habits  (Tabata)', artist: 'Tabata Songs',
  file: { durationSec: 70.4, path: '/Users/someone/secret.mp3' }, rhythm: { bpm: 126.4 },
  workout: {
    detected: true, confidence: 0.95, rounds: 2, workSec: 20.04, restSec: 9.96, intervals,
    countdowns: [{ into: 'work', round: 1, targetSec: 10, points: [{ timeSec: 9, count: 1 }, { timeSec: 10, count: 0, label: 'go' }] }],
    textEvents: [{ timeSec: 11.4, endSec: 12.8, text: 'Round 1', kind: 'round', round: 1, source: 'speech' }],
  },
};

test('convert: catalog entry and timeline carry no local paths, drop 0-count points, and preserve textEvents', () => {
  assert.equal(validTrack(track), null);
  assert.equal(songName(track), 'Bad Habits');
  const c = toCatalogEntry(track);
  assert.deepEqual([c.durationSec, c.bpm, c.workSec, c.restSec], [70, 126, 20, 10]);
  const tl = toVideoTimeline(track);
  assert.deepEqual(tl.countdowns[0].points.map((p) => p.label), ['1']);
  assert.deepEqual(tl.textEvents, [{ timeSec: 11.4, endSec: 12.8, text: 'Round 1', kind: 'round', round: 1 }]);
  assert.ok(!JSON.stringify(tl).includes('/Users/'));
});

test('convert: rejects weak or broken tracks', () => {
  assert.match(validTrack({ ...track, youtubeId: 'x' }), /YouTube/);
  assert.match(validTrack({ ...track, workout: { ...track.workout, confidence: 0.5 } }), /confidence/);
  assert.match(validTrack({ ...track, workout: { ...track.workout, intervals: [{ type: 'work', startSec: 5, endSec: 5 }] } }), /bad interval/);
});
