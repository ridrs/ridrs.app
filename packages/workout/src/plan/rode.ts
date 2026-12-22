// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ActivityState, NextRide } from '@ridrs/contracts';

/**
 * Whether a finished ride rode the next ride: every part the next ride holds was ridden (its
 * workout, from the library or as the planned entry, and its route), and it holds at least one.
 */
export function rodeNextRide(next: NextRide, finished: ActivityState): boolean {
  if (finished.state !== 'finished') return false;
  if (!next.workout && !next.route) return false;
  if (next.workout) {
    const ridden = finished.workout;
    const same =
      next.workout.kind === 'library'
        ? ridden?.library?.from === next.workout.from &&
          ridden.library.workoutId === next.workout.workoutId
        : ridden?.planned?.provider === next.workout.from && ridden.planned.id === next.workout.id;
    if (!same) return false;
  }
  if (next.route) {
    const world = finished.world;
    if (
      world?.landscape !== next.route.world.landscape ||
      world?.route !== next.route.world.route
    ) {
      return false;
    }
  }
  return true;
}
