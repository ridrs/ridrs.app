// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A library entry with a template (ADR 0174) at a chosen length: what a calendar plans and a
 * ride rides. Apart from the template module's index, which the website bundles without the
 * metrics.
 */

import type { LibraryWorkout } from '@ridrs/contracts';
import { workoutMetrics } from '../core/metrics.ts';
import { lengthWithin, workoutAtLength } from './library.ts';

/**
 * The entry at `seconds`: its name, steps, length, load and workout those of its template at that
 * length. The entry as it is without a length, without a template, or at a length the template
 * does not offer.
 */
export function libraryEntryAtLength(
  entry: LibraryWorkout,
  seconds: number | undefined,
): LibraryWorkout {
  const length = lengthWithin(entry.template, seconds);
  if (length === undefined || !entry.workout) return entry;
  const workout = workoutAtLength(entry.template, length, entry.workout);
  const { trainingLoad: _, ...rest } = entry;
  const metrics = workoutMetrics(workout);
  return {
    ...rest,
    name: workout.name,
    durationSeconds: metrics.durationSeconds,
    ...(metrics.trainingLoad === undefined
      ? {}
      : { trainingLoad: Math.round(metrics.trainingLoad) }),
    steps: workout.steps,
    workout,
  };
}
