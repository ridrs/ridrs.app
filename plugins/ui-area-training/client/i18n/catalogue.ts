// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Catalogs } from '@ridrs/ui-sdk';

const en = {
  importWorkouts: 'Import workouts',
  newWorkout: 'New workout',
};

const de: typeof en = {
  importWorkouts: 'Workouts importieren',
  newWorkout: 'Neues Workout',
};

export const catalogueMessages: Catalogs<typeof en> = { en, de };
