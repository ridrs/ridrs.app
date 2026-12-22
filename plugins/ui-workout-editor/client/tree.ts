// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workout, WorkoutRepeat, WorkoutStep, WorkoutTarget } from '@ridrs/contracts';
import { workoutTimeline } from '@ridrs/workout';
import { type EditableUnit, powerTargetOf, shapeOf } from './model.ts';

/**
 * What the step tree shows (headless): the number of each step by its place, the rows a person
 * can walk with the keyboard, and what a block adds up to. Numbers come from the place, never from
 * the ids: an imported step keeps the id `2.1` wherever it is moved.
 */

/** The number of every step by its place: `1`, `2`, `2.1`, `2.1.1`. */
export function stepNumbers(steps: readonly WorkoutStep[]): ReadonlyMap<string, string> {
  const numbers = new Map<string, string>();
  const walk = (list: readonly WorkoutStep[], prefix: string) => {
    list.forEach((step, index) => {
      const number = `${prefix}${index + 1}`;
      numbers.set(step.id, number);
      if (step.kind === 'repeat') walk(step.steps, `${number}.`);
    });
  };
  walk(steps, '');
  return numbers;
}

/** A row of the tree as it is shown: a folded block hides its steps. */
export interface TreeRow {
  readonly id: string;
  readonly depth: number;
  /** The block that holds the step; none at the top. */
  readonly parent: string | undefined;
}

/** The rows in the order of the tree, without the steps of folded blocks. */
export function visibleRows(
  steps: readonly WorkoutStep[],
  folded: ReadonlySet<string>,
): readonly TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (list: readonly WorkoutStep[], depth: number, parent: string | undefined) => {
    for (const step of list) {
      rows.push({ id: step.id, depth, parent });
      if (step.kind === 'repeat' && !folded.has(step.id)) walk(step.steps, depth + 1, step.id);
    }
  };
  walk(steps, 1, undefined);
  return rows;
}

/** The span of the power targets inside a block, where they share one unit. */
export interface TargetSpan {
  readonly unit: EditableUnit;
  readonly low: number;
  readonly high: number;
}

/** What a block adds up to: its length over all its rounds, and the span of its targets. */
export interface BlockSummary {
  readonly seconds: number;
  /** Some length is estimated, or the block ends otherwise than by a count and is counted once. */
  readonly estimated: boolean;
  readonly span: TargetSpan | undefined;
}

export function blockSummary(block: WorkoutRepeat, workout: Workout): BlockSummary {
  // The block alone, without its song: a song's lead-in belongs before the block, not to it.
  const { music: _song, ...plain } = block;
  const timeline = workoutTimeline({ ...workout, steps: [plain] });
  let span: TargetSpan | undefined;
  let mixed = false;
  const walk = (list: readonly WorkoutStep[]) => {
    for (const step of list) {
      if (step.kind === 'repeat') {
        walk(step.steps);
        continue;
      }
      const target = powerTargetOf(step);
      if (!target) continue;
      const values = [
        target.start.low,
        target.start.high,
        ...(target.end ? [target.end.low, target.end.high] : []),
      ];
      const low = Math.min(...values);
      const high = Math.max(...values);
      if (span === undefined) span = { unit: target.unit, low, high };
      else if (span.unit !== target.unit) mixed = true;
      else
        span = { unit: span.unit, low: Math.min(span.low, low), high: Math.max(span.high, high) };
    }
  };
  walk(block.steps);
  return {
    seconds: timeline.durationSeconds,
    estimated: timeline.estimated,
    span: mixed ? undefined : span,
  };
}

const EN_DASH = '–';
const ARROW = '→';

/** A number of a target: a zone reads `Z3`, other units their value. */
const valueText = (unit: EditableUnit, value: number) =>
  unit === 'power-zone' ? `Z${value}` : String(Math.round(value * 10) / 10);

/**
 * How a power target reads: `100` steady, `50 → 75` a ramp, `85–95` a range (ADR 0081: a range is
 * not a ramp), and `numbers`, its bare numbers from low to high or from start to end.
 */
export function targetText(target: WorkoutTarget & { unit: EditableUnit }): {
  text: string;
  numbers: string;
} {
  const { unit } = target;
  const shape = shapeOf(target);
  if (shape === 'steady')
    return { text: valueText(unit, target.start.low), numbers: String(target.start.low) };
  if (shape === 'ramp') {
    const to = (target.end ?? target.start).low;
    return {
      text: `${valueText(unit, target.start.low)} ${ARROW} ${valueText(unit, to)}`,
      numbers: `${target.start.low}${EN_DASH}${to}`,
    };
  }
  return {
    text: `${valueText(unit, target.start.low)}${EN_DASH}${valueText(unit, target.start.high)}`,
    numbers: `${target.start.low}${EN_DASH}${target.start.high}`,
  };
}

/** How the span of a block reads: `100` or `50–100`. */
export function spanText(span: TargetSpan): string {
  return span.low === span.high
    ? valueText(span.unit, span.low)
    : `${valueText(span.unit, span.low)}${EN_DASH}${valueText(span.unit, span.high)}`;
}
