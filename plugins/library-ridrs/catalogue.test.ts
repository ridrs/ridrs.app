// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Workout } from '@ridrs/contracts';
import {
  compileTemplate,
  durationChoices,
  templateWorkout,
  validateWorkout,
  workoutMetrics,
} from '@ridrs/workout';
import { describe, expect, it } from 'vitest';
import { catalogue } from './catalogue.ts';

const dir = resolve(import.meta.dirname, 'resources/workouts');
const files = readdirSync(dir)
  .filter((file) => file.endsWith('.template.json'))
  .map((file) => file.slice(0, -'.template.json'.length))
  .sort();
const vector = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, '../../packages/workout/test-vectors/templates-nominal.json'),
    'utf8',
  ),
) as { readonly workouts: Record<string, Workout> };
const builtIn = catalogue();

describe('the built-in catalogue (ADR 0086, ADR 0174)', () => {
  it('holds templates only, and lists every one in the bundled modules', () => {
    expect(
      readdirSync(dir).filter((file) => file.endsWith('.json') && !file.endsWith('.template.json')),
    ).toEqual([]);
    expect(builtIn.map(({ workout }) => workout.id).sort()).toEqual(files);
  });

  it.each(builtIn)(
    '$workout.id: at its usual length the workout of the test vector',
    ({ workout }) => {
      // A change to a template shows in the test vector: write it again only on purpose.
      expect(workout).toEqual(vector.workouts[workout.id]);
      expect(workout.author).toBeTruthy();
      expect(workout.license).toBe('CC-BY-SA-4.0');
    },
  );

  it.each(builtIn)(
    '$workout.id: compiles without a warning, and lasts every length it offers',
    ({ template, compiled }) => {
      expect(compileTemplate(template).warnings).toEqual([]);
      for (const seconds of durationChoices(compiled)) {
        const workout = templateWorkout(compiled, seconds);
        expect(workoutMetrics(workout).durationSeconds).toBe(seconds);
        expect(validateWorkout(workout)).toEqual([]);
      }
    },
  );

  it('offers a choice of length for every workout but the FTP ramp test', () => {
    expect(
      builtIn
        .filter(({ compiled }) => durationChoices(compiled).length === 1)
        .map(({ workout }) => workout.id),
    ).toEqual(['ftp-ramp-test']);
  });
});
