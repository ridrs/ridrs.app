// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type LibraryWorkout,
  type Workout,
  type WorkoutTemplateFile,
  workoutSchema,
  workoutTemplateFileSchema,
} from '@ridrs/contracts';
import {
  type CompiledTemplate,
  compileTemplate,
  templateWorkout,
  workoutMetrics,
} from '@ridrs/workout';
import dieselAndPunch from './resources/workouts/diesel-and-punch.template.json' with {
  type: 'json',
};
import ftpRampTest from './resources/workouts/ftp-ramp-test.template.json' with { type: 'json' };
import gentleWaves from './resources/workouts/gentle-waves.template.json' with { type: 'json' };
import halfHourTwice from './resources/workouts/half-hour-twice.template.json' with {
  type: 'json',
};
import heartbreaker4020 from './resources/workouts/heartbreaker-40-20.template.json' with {
  type: 'json',
};
import hourPowerPeak from './resources/workouts/hour-power-peak.template.json' with {
  type: 'json',
};
import lactateShuttle from './resources/workouts/lactate-shuttle.template.json' with {
  type: 'json',
};
import longEndurance2x50 from './resources/workouts/long-endurance-2x50.template.json' with {
  type: 'json',
};
import oxygenThief from './resources/workouts/oxygen-thief.template.json' with { type: 'json' };
import racePrimer from './resources/workouts/race-primer.template.json' with { type: 'json' };
import recoverySpinUps from './resources/workouts/recovery-spin-ups.template.json' with {
  type: 'json',
};
import sweetSpot3x12 from './resources/workouts/sweet-spot-3x12.template.json' with {
  type: 'json',
};
import theAggressor from './resources/workouts/the-aggressor.template.json' with { type: 'json' };
import threshold3x15 from './resources/workouts/threshold-3x15.template.json' with { type: 'json' };
import tractorDiesel from './resources/workouts/tractor-diesel.template.json' with { type: 'json' };
import vo2max4x4 from './resources/workouts/vo2max-4x4.template.json' with { type: 'json' };
import vo2max3015 from './resources/workouts/vo2max-30-15.template.json' with { type: 'json' };

// Imported as modules, so that the bundler ships them and the WebView needs no file access. A
// test checks that every template of resources/workouts/ is listed here (ADR 0174). The order is the order of the
// library: from easy to hard, by kind.
const FILES: readonly unknown[] = [
  recoverySpinUps,
  gentleWaves,
  longEndurance2x50,
  tractorDiesel,
  halfHourTwice,
  sweetSpot3x12,
  dieselAndPunch,
  threshold3x15,
  hourPowerPeak,
  lactateShuttle,
  vo2max4x4,
  oxygenThief,
  vo2max3015,
  heartbreaker4020,
  theAggressor,
  racePrimer,
  // Tests last: not training, but where its zones come from.
  ftpRampTest,
];

/** A built-in workout: its template and the workout it is at its usual length. */
export interface BuiltIn {
  readonly template: WorkoutTemplateFile;
  readonly compiled: CompiledTemplate;
  readonly workout: Workout;
}

/**
 * The built-in workouts (ADR 0174), from their templates; a template that does not compile, or
 * whose workout fails its schema, stops the plugin loudly.
 */
export function catalogue(files: readonly unknown[] = FILES): BuiltIn[] {
  return files.map((file) => {
    const template = workoutTemplateFileSchema.parse(file);
    const { template: compiled, errors } = compileTemplate(template);
    if (!compiled) {
      throw new Error(`${template.id}: ${errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
    }
    return { template, compiled, workout: workoutSchema.parse(templateWorkout(compiled)) };
  });
}

/** A workout as its library entry; a built-in one with its template. */
export function libraryWorkout(workout: Workout, template?: WorkoutTemplateFile): LibraryWorkout {
  const metrics = workoutMetrics(workout);
  const folder = workout.category ?? workout.focus;
  return {
    id: workout.id,
    name: workout.name,
    ...(workout.description ? { description: workout.description } : {}),
    sport: workout.sport,
    durationSeconds: metrics.durationSeconds,
    ...(metrics.trainingLoad === undefined
      ? {}
      : { trainingLoad: Math.round(metrics.trainingLoad) }),
    steps: workout.steps,
    ...(folder ? { folder } : {}),
    workout,
    ...(template ? { template } : {}),
  };
}
