// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workout, WorkoutInterval, WorkoutRepeat, WorkoutStep } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import {
  blankWorkout,
  canMoveIntoBlockAbove,
  moveIntoBlockAbove,
  moveOutOfBlock,
  powerTargetOf,
  setShape,
} from './model.ts';
import { blockSummary, spanText, stepNumbers, targetText, visibleRows } from './tree.ts';

const power = (
  id: string,
  seconds: number,
  low: number,
  end?: number,
  high = low,
): WorkoutInterval => ({
  kind: 'interval',
  id,
  duration: { kind: 'time', seconds },
  effort: {
    kind: 'target',
    primary: {
      unit: 'percent-ftp',
      start: { low, high },
      ...(end === undefined ? {} : { end: { low: end, high: end } }),
    },
  },
});
const block = (id: string, reps: number, steps: WorkoutStep[]): WorkoutRepeat => ({
  kind: 'repeat',
  id,
  until: { kind: 'count', reps },
  steps,
});
const workoutOf = (...steps: WorkoutStep[]): Workout => ({ ...blankWorkout(), name: 'W', steps });
const titles = (workout: Workout) =>
  [...stepNumbers(workout.steps).entries()].map(([id, number]) => `${number} ${id}`);

/** Warm-up, 3 × (2 × on, off), cool-down. */
const NESTED = workoutOf(
  power('w', 600, 50, 75),
  block('r', 3, [block('n', 2, [power('a', 240, 100)]), power('b', 120, 50)]),
  power('c', 300, 65, 45),
);

describe('the numbers of the tree', () => {
  it('number every step by its place, at every level', () => {
    expect(titles(NESTED)).toEqual(['1 w', '2 r', '2.1 n', '2.1.1 a', '2.2 b', '3 c']);
  });

  it('leave out the steps of a folded block from the rows to walk', () => {
    expect(visibleRows(NESTED.steps, new Set(['n'])).map((row) => row.id)).toEqual([
      'w',
      'r',
      'n',
      'b',
      'c',
    ]);
    expect(visibleRows(NESTED.steps, new Set(['r'])).map((row) => row.id)).toEqual(['w', 'r', 'c']);
    expect(visibleRows(NESTED.steps, new Set()).find((row) => row.id === 'a')).toEqual({
      id: 'a',
      depth: 3,
      parent: 'n',
    });
  });
});

describe('what a block adds up to', () => {
  it('counts its rounds, the rounds of a block inside it too', () => {
    const summary = blockSummary(NESTED.steps[1] as WorkoutRepeat, NESTED);
    expect(summary).toEqual({
      seconds: 3 * (2 * 240 + 120),
      estimated: false,
      span: { unit: 'percent-ftp', low: 50, high: 100 },
    });
  });

  it('leaves the last rest out of the last round where the block skips it', () => {
    const skipping = {
      ...block('r', 3, [power('a', 240, 100), power('b', 120, 50)]),
      skipLastRest: true,
    };
    expect(blockSummary(skipping, workoutOf(skipping)).seconds).toBe(3 * 360 - 120);
  });

  it('has no span where its targets mix units', () => {
    const watts: WorkoutInterval = {
      ...power('x', 60, 200),
      effort: { kind: 'target', primary: { unit: 'watts', start: { low: 200, high: 200 } } },
    };
    expect(blockSummary(block('r', 2, [power('a', 60, 100), watts]), NESTED).span).toBeUndefined();
  });

  it('is estimated where it ends otherwise than by a count', () => {
    const until: WorkoutRepeat = {
      ...block('r', 1, [power('a', 60, 100)]),
      until: { kind: 'time', seconds: 600 },
    };
    expect(blockSummary(until, workoutOf(until)).estimated).toBe(true);
  });
});

describe('how a target reads', () => {
  const target = (step: WorkoutInterval) => {
    const found = powerTargetOf(step);
    if (!found) throw new Error('no power target');
    return targetText(found);
  };
  it('tells a ramp from a range (ADR 0081)', () => {
    expect(target(power('a', 60, 100))).toEqual({ text: '100', numbers: '100' });
    expect(target(power('a', 60, 50, 75))).toEqual({ text: '50 → 75', numbers: '50–75' });
    expect(target(power('a', 60, 85, undefined, 95))).toEqual({ text: '85–95', numbers: '85–95' });
  });
  it('names zones as zones', () => {
    expect(spanText({ unit: 'power-zone', low: 2, high: 4 })).toBe('Z2–Z4');
    expect(spanText({ unit: 'percent-ftp', low: 100, high: 100 })).toBe('100');
  });
});

describe('the shape of a target', () => {
  const shapeOfStep = (step: WorkoutInterval) =>
    targetText(powerTargetOf(step) ?? (undefined as never)).text;
  it('opens a steady value to a range around it and to a ramp, and back', () => {
    const steady = power('a', 60, 100);
    expect(shapeOfStep(setShape(steady, 'range'))).toBe('95–105');
    expect(shapeOfStep(setShape(steady, 'ramp'))).toBe('100 → 100');
    expect(shapeOfStep(setShape(setShape(steady, 'range'), 'ramp'))).toBe('95 → 105');
    expect(shapeOfStep(setShape(power('a', 60, 90, undefined, 110), 'steady'))).toBe('100');
    expect(shapeOfStep(setShape(power('a', 60, 95, 105), 'steady'))).toBe('95');
    expect(shapeOfStep(setShape(power('a', 60, 105, 95), 'range'))).toBe('95–105');
  });
  it('opens a zone to the next zone', () => {
    const zone: WorkoutInterval = {
      ...power('a', 60, 3),
      effort: { kind: 'target', primary: { unit: 'power-zone', start: { low: 3, high: 3 } } },
    };
    expect(shapeOfStep(setShape(zone, 'range'))).toBe('Z3–Z4');
  });
});

describe('moving into and out of blocks', () => {
  it('moves a step to the end of the block right above it', () => {
    expect(canMoveIntoBlockAbove(NESTED, 'c')).toBe(true);
    expect(canMoveIntoBlockAbove(NESTED, 'r')).toBe(false);
    expect(titles(moveIntoBlockAbove(NESTED, 'c'))).toEqual([
      '1 w',
      '2 r',
      '2.1 n',
      '2.1.1 a',
      '2.2 b',
      '2.3 c',
    ]);
    expect(moveIntoBlockAbove(NESTED, 'w')).toBe(NESTED);
  });
  it('moves a step out of its block, right behind the block', () => {
    expect(titles(moveOutOfBlock(NESTED, 'a'))).toEqual([
      '1 w',
      '2 r',
      '2.1 n',
      '2.2 a',
      '2.3 b',
      '3 c',
    ]);
    expect(titles(moveOutOfBlock(NESTED, 'b'))).toEqual([
      '1 w',
      '2 r',
      '2.1 n',
      '2.1.1 a',
      '3 b',
      '4 c',
    ]);
    expect(moveOutOfBlock(NESTED, 'w')).toBe(NESTED);
  });
});
