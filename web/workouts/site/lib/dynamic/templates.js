// SPDX-License-Identifier: AGPL-3.0-or-later
// The 16 built-in workouts as files of the ridrs workout template format (template-format.js, documented on the site
// under #format). The files are CC-BY-SA-4.0 like the workouts themselves (plugins/library-ridrs/resources/workouts);
// at its original length each one resolves to exactly the library file (test/dynamic.test.js). Order: the library's.
import { compileTemplate } from './template-format.js';
import recoverySpinUps from './templates/recovery-spin-ups.json' with { type: 'json' };
import gentleWaves from './templates/gentle-waves.json' with { type: 'json' };
import longEndurance2x50 from './templates/long-endurance-2x50.json' with { type: 'json' };
import tractorDiesel from './templates/tractor-diesel.json' with { type: 'json' };
import halfHourTwice from './templates/half-hour-twice.json' with { type: 'json' };
import sweetSpot3x12 from './templates/sweet-spot-3x12.json' with { type: 'json' };
import dieselAndPunch from './templates/diesel-and-punch.json' with { type: 'json' };
import threshold3x15 from './templates/threshold-3x15.json' with { type: 'json' };
import hourPowerPeak from './templates/hour-power-peak.json' with { type: 'json' };
import lactateShuttle from './templates/lactate-shuttle.json' with { type: 'json' };
import vo2max4x4 from './templates/vo2max-4x4.json' with { type: 'json' };
import oxygenThief from './templates/oxygen-thief.json' with { type: 'json' };
import vo2max3015 from './templates/vo2max-30-15.json' with { type: 'json' };
import heartbreaker4020 from './templates/heartbreaker-40-20.json' with { type: 'json' };
import theAggressor from './templates/the-aggressor.json' with { type: 'json' };
import racePrimer from './templates/race-primer.json' with { type: 'json' };

export const TEMPLATE_FILES = [recoverySpinUps, gentleWaves, longEndurance2x50, tractorDiesel, halfHourTwice, sweetSpot3x12, dieselAndPunch, threshold3x15, hourPowerPeak, lactateShuttle, vo2max4x4, oxygenThief, vo2max3015, heartbreaker4020, theAggressor, racePrimer];

/** The compiled templates; a built-in file with a problem stops the site loudly. */
export const TEMPLATES = TEMPLATE_FILES.map((file) => {
  const { template, errors } = compileTemplate(file);
  if (errors.length) throw new Error(`${file.id}: ${errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  return template;
});
