// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PlannedWorkout, Workout } from '@ridrs/contracts';

type Chartable = Pick<PlannedWorkout, 'id' | 'name' | 'sport' | 'description' | 'steps'> & {
  readonly workout?: Workout;
};

const made = new WeakMap<object, Workout | null>();

/**
 * The canonical workout to draw: the library's whole workout where it has one, else the steps of
 * the entry. None without steps: nothing to draw. Remembered per object, so an unchanged
 * calendar costs nothing on the next render.
 */
export function chartWorkout(item: Chartable): Workout | undefined {
  const known = made.get(item);
  if (known !== undefined) return known ?? undefined;
  const workout =
    item.workout ??
    (item.steps.length === 0
      ? null
      : ({
          format: 'ridrs-workout',
          version: 1,
          id: item.id,
          name: item.name,
          sport: item.sport,
          source: { kind: 'provider' },
          steps: item.steps,
        } satisfies Workout));
  made.set(item, workout);
  return workout ?? undefined;
}
