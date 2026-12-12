// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Workout, workoutSchema } from '@ridrs/contracts';
import { importFit, importIntervalsText, importZwo, validateWorkout } from '@ridrs/workout';

/**
 * What a source lacks, from `sources/<name>.meta.json` (ADR 0086); the name and the description for
 * a source that cannot hold them (intervals.icu's workout text), and a test's mark (ADR 0173).
 */
export type CatalogueMeta = Pick<Workout, 'sport' | 'author' | 'license' | 'focus' | 'category' | 'subcategory' | 'tags'> &
  Partial<Pick<Workout, 'name' | 'description' | 'test'>>;

/**
 * The formats of a source, by its extension: ZWO, FIT, or intervals.icu's workout text (`.txt`),
 * which holds targets in watts, as a ramp test's steps are (ADR 0172).
 */
export const SOURCE_FORMATS = { zwo: 'zwo', fit: 'fit', txt: 'intervals' } as const;
export type SourceFormat = (typeof SOURCE_FORMATS)[keyof typeof SOURCE_FORMATS];

/** The name and the format of a source file, or nothing for a file that is not a source. */
export function sourceOf(file: string): { name: string; extension: string; format: SourceFormat } | undefined {
  const dot = file.lastIndexOf('.');
  const extension = file.slice(dot + 1);
  const format = SOURCE_FORMATS[extension as keyof typeof SOURCE_FORMATS];
  return dot > 0 && format ? { name: file.slice(0, dot), extension, format } : undefined;
}

/**
 * The canonical workout of a source: the same importer as the rider's import, the meta file
 * merged over it. No clock and no hash, so that the output is the same on every run.
 */
export function convertSource(
  name: string,
  source: string | Uint8Array,
  meta: CatalogueMeta,
  format: SourceFormat = 'zwo',
): Workout {
  const fileName = `${name}.${format === 'intervals' ? 'txt' : format}`;
  const options = { id: name, fileName, sourceKind: 'builtin' } as const;
  const result =
    format === 'zwo'
      ? importZwo(source, options)
      : format === 'fit'
        ? importFit(source, options)
        : importIntervalsText(source, options);
  if (!result.ok || result.workouts.length !== 1 || !result.workouts[0]) {
    throw new Error(`${fileName}: ${result.diagnostics.map((d) => d.message).join('; ')}`);
  }
  const workout = workoutSchema.parse({ ...result.workouts[0], ...meta });
  const problems = validateWorkout(workout);
  if (problems.length > 0) {
    throw new Error(`${fileName}: ${problems.map((p) => p.message).join('; ')}`);
  }
  return workout;
}

/** The text of a canonical file. */
export const canonicalText = (workout: Workout): string => `${JSON.stringify(workout, null, 2)}\n`;
