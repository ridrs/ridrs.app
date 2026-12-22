// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workout, WorkoutEffort } from '@ridrs/contracts';
import { zoneColour } from '@ridrs/presentation';
import { workoutTimeline } from '@ridrs/workout';
import { describe, expect, it } from 'vitest';
import {
  cadenceOf,
  clock,
  countdownAt,
  cueAt,
  effortLevel,
  effortOf,
  elapsedSeconds,
  inkOn,
  rangeText,
  repeatLabel,
  scaledEffort,
  spanOf,
  vivid,
  workoutEntries,
} from './model.ts';

const watts = (low: number, high = low, end?: number): WorkoutEffort => ({
  kind: 'target',
  primary: {
    unit: 'watts',
    start: { low, high },
    ...(end === undefined ? {} : { end: { low: end, high: end } }),
  },
});

describe('scaledEffort', () => {
  it('scales a power target, a range and a ramp by the intensity', () => {
    expect(scaledEffort(watts(200, 220, 300), 110)).toEqual(watts(220, 242, 330));
  });

  it('keeps 100 %, a free ride and a heart-rate target as they are', () => {
    const steady = watts(200);
    expect(scaledEffort(steady, 100)).toBe(steady);
    expect(scaledEffort({ kind: 'free' }, 120)).toEqual({ kind: 'free' });
    const heart: WorkoutEffort = {
      kind: 'target',
      primary: { unit: 'bpm', start: { low: 140, high: 150 } },
    };
    expect(scaledEffort(heart, 120)).toBe(heart);
  });
});

describe('clock', () => {
  it('reads minutes and seconds, and hours when there are some', () => {
    expect(clock(240)).toBe('4:00');
    expect(clock(107)).toBe('1:47');
    expect(clock(3723)).toBe('1:02:03');
    // A fraction of a second left is still that second.
    expect(clock(2.2)).toBe('0:03');
    expect(clock(-4)).toBe('0:00');
  });
});

describe('the target of a step', () => {
  it('shows watts with % beside them when the FTP is known', () => {
    expect(effortOf(watts(288), 250)).toEqual({ kind: 'power', watts: '288', percent: '115' });
    expect(effortOf(watts(125), 250)).toEqual({ kind: 'power', watts: '125', percent: '50' });
  });

  it('shows watts alone without an FTP', () => {
    expect(effortOf(watts(288), undefined)).toEqual({
      kind: 'power',
      watts: '288',
      percent: undefined,
    });
  });

  it('shows a range and a ramp', () => {
    expect(effortOf(watts(270, 290), 250)).toEqual({
      kind: 'power',
      watts: '270–290',
      percent: '108–116',
    });
    expect(effortOf(watts(125, 125, 188), 250)).toEqual({
      kind: 'power',
      watts: '125 → 188',
      percent: '50 → 75',
    });
  });

  it('keeps a target still in % and adds watts when it can', () => {
    const effort: WorkoutEffort = {
      kind: 'target',
      primary: { unit: 'percent-ftp', start: { low: 90, high: 90 } },
    };
    expect(effortOf(effort, 250)).toEqual({ kind: 'power', watts: '225', percent: '90' });
    expect(effortOf(effort, undefined)).toEqual({ kind: 'power', watts: undefined, percent: '90' });
  });

  it('names the steps without a power target', () => {
    expect(effortOf({ kind: 'free' }, 250)).toEqual({ kind: 'free' });
    expect(effortOf({ kind: 'max-effort' }, 250)).toEqual({ kind: 'max-effort' });
    expect(
      effortOf({ kind: 'target', primary: { unit: 'bpm', start: { low: 150, high: 150 } } }, 250),
    ).toEqual({
      kind: 'heart-rate',
      bpm: '150',
    });
  });

  it('reads the cadence beside the power', () => {
    const effort: WorkoutEffort = {
      kind: 'target',
      primary: { unit: 'watts', start: { low: 288, high: 288 } },
      secondary: [{ unit: 'rpm', start: { low: 95, high: 105 } }],
    };
    expect(cadenceOf(effort)).toBe('95–105');
    expect(cadenceOf(watts(288))).toBeUndefined();
    expect(cadenceOf({ kind: 'max-effort' })).toBeUndefined();
    expect(rangeText({ low: 90, high: 90 })).toBe('90');
  });
});

describe('the length of a segment', () => {
  it('splits it into hours, minutes and seconds', () => {
    expect(spanOf(240)).toEqual({ hours: 0, minutes: 4, seconds: 0 });
    expect(spanOf(90)).toEqual({ hours: 0, minutes: 1, seconds: 30 });
    expect(spanOf(3900.4)).toEqual({ hours: 1, minutes: 5, seconds: 0 });
    expect(spanOf(-3)).toEqual({ hours: 0, minutes: 0, seconds: 0 });
  });
});

describe('cues', () => {
  const cues = [
    { offsetSeconds: 30, durationSeconds: 15, text: 'Stay seated' },
    { offsetSeconds: 100, text: 'Out of the saddle' },
  ];

  it('are up from their offset for their duration', () => {
    expect(cueAt(cues, 29)).toBeUndefined();
    expect(cueAt(cues, 30)?.text).toBe('Stay seated');
    expect(cueAt(cues, 44)?.text).toBe('Stay seated');
    expect(cueAt(cues, 45)).toBeUndefined();
  });

  it('stay up ten seconds without a duration of their own', () => {
    expect(cueAt(cues, 109)?.text).toBe('Out of the saddle');
    expect(cueAt(cues, 110)).toBeUndefined();
  });
});

describe('the countdown', () => {
  it('counts 3, 2, 1 before a step that another follows', () => {
    expect([4, 3, 2, 1, 0].map((left) => countdownAt(left, true))).toEqual([
      undefined,
      3,
      2,
      1,
      undefined,
    ]);
  });

  it('is silent at the end of the workout and for steps without a time', () => {
    expect(countdownAt(2, false)).toBeUndefined();
    expect(countdownAt(undefined, true)).toBeUndefined();
  });
});

describe('the time in the step', () => {
  const base = { stepStartedAt: 1000, pausedAt: undefined, pausedMs: 0 };

  it('counts whole seconds from the start of the step', () => {
    expect(elapsedSeconds({ ...base, now: 1000 })).toBe(0);
    expect(elapsedSeconds({ ...base, now: 1999 })).toBe(0);
    expect(elapsedSeconds({ ...base, now: 134_000 })).toBe(133);
  });

  it('leaves out the time the ride stood still', () => {
    expect(elapsedSeconds({ ...base, now: 134_000, pausedMs: 30_000 })).toBe(103);
  });

  it('holds at the pause while it lasts', () => {
    expect(elapsedSeconds({ ...base, now: 500_000, pausedAt: 61_000 })).toBe(60);
  });

  it('never goes below the start', () => {
    expect(elapsedSeconds({ ...base, now: 0 })).toBe(0);
  });
});

describe('how hard a step is', () => {
  it('reads % FTP with an FTP, watts without one, and a ramp by its end', () => {
    expect(effortLevel(watts(288), 250)).toEqual({ value: 115.2, percentFtp: 115.2, max: false });
    expect(effortLevel(watts(288), undefined)).toEqual({
      value: 288,
      percentFtp: undefined,
      max: false,
    });
    expect(effortLevel(watts(100, 100, 200), 250).percentFtp).toBe(80);
    expect(effortLevel({ kind: 'max-effort' }, 250).max).toBe(true);
    expect(effortLevel({ kind: 'free' }, 250).value).toBeUndefined();
  });
});

describe('the colour of a zone', () => {
  it('spreads seven zones over the ramp as the chart does', () => {
    expect(zoneColour(1, 7)).toBe('#0a3aff');
    expect(zoneColour(7, 7)).toBe('#8b49fa');
  });

  it('lights it in Display P3 at full brightness', () => {
    expect(vivid('#0a3aff')).toBe('color(display-p3 0.039 0.227 1.000)');
  });

  it('writes on its chip in the ink that reads best', () => {
    expect(inkOn('#0a3aff')).toBe('#f2f5fa');
    expect(inkOn('#f5ff3d')).toBe('#0b1220');
    expect(inkOn('#0ffae3')).toBe('#0b1220');
  });
});

describe('repeatLabel and workoutEntries', () => {
  const interval = (id: string, seconds: number, w: number) =>
    ({
      kind: 'interval',
      id,
      duration: { kind: 'time', seconds },
      effort: watts(w),
    }) as const;

  const nested: Workout = {
    format: 'ridrs-workout',
    version: 1,
    id: 'nested',
    name: 'Nested',
    sport: 'virtual-ride',
    source: { kind: 'builtin' },
    steps: [
      {
        kind: 'repeat',
        id: 'outer',
        until: { kind: 'count', reps: 2 },
        steps: [
          interval('over', 120, 238),
          {
            kind: 'repeat',
            id: 'inner',
            until: { kind: 'count', reps: 4 },
            skipLastRest: true,
            steps: [interval('on', 20, 350), interval('off', 10, 125)],
          },
          interval('rest', 120, 138),
        ],
      },
      interval('cool', 240, 110),
    ],
  };

  it('keeps the two innermost counters separate across unwrapped outer rounds', () => {
    const workout: Workout = {
      ...nested,
      steps: [
        { kind: 'repeat', id: 'course', until: { kind: 'count', reps: 2 }, steps: nested.steps },
      ],
    };
    const { segments } = workoutTimeline(workout);
    const entries = workoutEntries(segments, 19 + 16, 20, 2);
    expect(entries.map((entry) => entry.state)).toEqual(['done', 'done', 'active', 'coming']);
    expect(entries[2]).toMatchObject({
      kind: 'repeat',
      count: 2,
      round: 2,
      durationSeconds: 700,
      steps: [
        { kind: 'step', state: 'done' },
        { kind: 'repeat', round: 4, count: 4, steps: [{ kind: 'step', state: 'current' }] },
        { kind: 'step', state: 'coming' },
      ],
    });
    const flat = workoutEntries(segments, 35, 10, 0);
    expect(flat).toHaveLength(10);
    expect(flat.every((row) => row.kind === 'step')).toBe(true);
    expect(flat.filter((row) => row.state === 'current')).toHaveLength(1);
  });

  it('formats active rounds as n/m and upcoming or done repeats as m×', () => {
    expect(repeatLabel(4, 3)).toBe('3/4');
    expect(repeatLabel(4, undefined)).toBe('4×');
    expect(repeatLabel(undefined, 2)).toBe('2');
    expect(repeatLabel(undefined, undefined)).toBe('↻');
  });

  it('unwraps outer repeats and backfills earlier done entries near the end of the workout', () => {
    const { segments } = workoutTimeline(nested);
    // Index 14 is outer round 2, inner round 3 ("on" 20 s); index 16 is inner round 4 ("on" 20 s, last rest skipped).
    const inRound3 = workoutEntries(segments, 14, 10);
    expect(inRound3.map((e) => `${e.kind}:${e.state}`)).toEqual([
      'step:done',
      'repeat:done',
      'step:done',
      'step:done',
      'repeat:active',
      'step:coming',
      'step:coming',
    ]);
    const active = inRound3[4];
    expect(
      active?.kind === 'repeat' && {
        round: active.round,
        count: active.count,
        durationSeconds: active.durationSeconds,
        steps: active.steps.map((s) => `${s.segment.stepId}:${s.state}`),
      },
    ).toEqual({
      round: 3,
      count: 4,
      durationSeconds: 110,
      steps: ['on:current', 'off:coming'],
    });

    const inRound4 = workoutEntries(segments, 16, 10);
    const lastRound = inRound4[4];
    expect(lastRound?.kind === 'repeat' && lastRound.steps.map((s) => s.segment.stepId)).toEqual([
      'on',
    ]);

    // Index 18 is the final cool-down step: earlier done blocks stay visible so the list does not shrink to 2 rows.
    const atEnd = workoutEntries(segments, 18, 10);
    expect(atEnd.map((e) => `${e.kind}:${e.state}`)).toEqual([
      'step:done',
      'repeat:done',
      'step:done',
      'step:done',
      'repeat:done',
      'step:done',
      'step:current',
    ]);
  });

  it('keeps a finished repeat block expanded with its last round dimmed when moving to the next step', () => {
    const { segments } = workoutTimeline(nested);
    // Index 17 is outer round 2 "rest" right after the 4× inner block finished (round 4 skipped last rest).
    const afterBlock = workoutEntries(segments, 17, 10);
    const currentIdx = afterBlock.findIndex((e) => e.state === 'current');
    const doneBlock = afterBlock[currentIdx - 1];
    expect(
      doneBlock?.kind === 'repeat' && {
        state: doneBlock.state,
        count: doneBlock.count,
        steps: doneBlock.steps.map((s) => `${s.segment.stepId}:${s.state}`),
      },
    ).toEqual({
      state: 'done',
      count: 4,
      steps: ['on:done'],
    });
    expect(afterBlock[currentIdx]).toMatchObject({
      kind: 'step',
      state: 'current',
    });
  });
});
