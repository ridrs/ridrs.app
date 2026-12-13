// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A library workout with a template (ADR 0174) at a chosen length: what the briefing, the details
 * and the editor show and ride. The template file is compiled once per file object.
 */

import type { Workout, WorkoutSource } from '@ridrs/contracts';
import { compileTemplate } from './compile.ts';
import type { CompiledTemplate } from './model.ts';
import { durationChoices, nominalDuration } from './resolve.ts';
import { templateWorkout } from './workout.ts';

const compiled = new WeakMap<object, CompiledTemplate | null>();

/** A template file compiled, or nothing where it does not compile. */
export function compiledTemplateOf(file: object | undefined): CompiledTemplate | undefined {
  if (!file) return undefined;
  let template = compiled.get(file);
  if (template === undefined) {
    template = compileTemplate(file).template;
    compiled.set(file, template);
  }
  return template ?? undefined;
}

/** What a library entry with a template offers: its lengths and its usual one. */
export interface TemplateLengths {
  /** In seconds, shortest first; more than one where there is something to choose. */
  readonly choices: readonly number[];
  readonly usual: number;
}

/** The lengths of a template file; nothing without one. */
export function templateLengths(file: object | undefined): TemplateLengths | undefined {
  const template = compiledTemplateOf(file);
  return template
    ? { choices: durationChoices(template), usual: nominalDuration(template) }
    : undefined;
}

/** A length that a template file can have: the one asked for where it is one of its choices. */
export function lengthWithin(
  file: object | undefined,
  seconds: number | undefined,
): number | undefined {
  return seconds !== undefined && templateLengths(file)?.choices.includes(seconds)
    ? seconds
    : undefined;
}

/**
 * The workout of a library entry at a length: its template at it, where it has one and the length
 * is one of its choices; else `workout` as it is.
 */
export function workoutAtLength(
  file: object | undefined,
  seconds: number | undefined,
  workout: Workout,
  source: WorkoutSource = workout.source,
): Workout {
  const template = compiledTemplateOf(file);
  if (!template || lengthWithin(file, seconds) === undefined) return workout;
  return templateWorkout(template, seconds, { source });
}
