// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import type { LibraryWorkout, Workout } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { workoutMetrics } from '../core/metrics.ts';
import { compileTemplate } from './compile.ts';
import { libraryEntryAtLength } from './entry.ts';
import { templateWorkout } from './workout.ts';

const file = JSON.parse(
  readFileSync(
    new URL(
      '../../../../plugins/library-ridrs/resources/workouts/sweet-spot-3x12.template.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as object;
const template = compileTemplate(file).template;
if (!template) throw new Error('The template does not compile');
const usual = templateWorkout(template);
const entry: LibraryWorkout = {
  id: usual.id,
  name: usual.name,
  sport: usual.sport,
  durationSeconds: workoutMetrics(usual).durationSeconds,
  steps: usual.steps,
  workout: usual,
  template: file as LibraryWorkout['template'],
};

describe('libraryEntryAtLength', () => {
  it('gives the entry at a length it offers: name, steps, length, load and workout follow', () => {
    const at = libraryEntryAtLength(entry, 55 * 60);
    expect(at.name).toBe('Sweet Spot 3×11');
    expect(at.durationSeconds).toBe(55 * 60);
    expect(workoutMetrics(at.workout as Workout).durationSeconds).toBe(55 * 60);
    expect(at.steps).toEqual(at.workout?.steps);
    expect(at.trainingLoad).toBe(
      Math.round(workoutMetrics(at.workout as Workout).trainingLoad ?? 0),
    );
    expect(at.id).toBe(entry.id);
    expect(at.template).toBe(entry.template);
  });

  it('keeps the entry as it is without a length, or at one it does not offer', () => {
    expect(libraryEntryAtLength(entry, undefined)).toBe(entry);
    expect(libraryEntryAtLength(entry, 61)).toBe(entry);
    const { template: _, ...plain } = entry;
    expect(libraryEntryAtLength(plain, 55 * 60)).toBe(plain);
  });
});
