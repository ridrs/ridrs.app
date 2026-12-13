// SPDX-License-Identifier: AGPL-3.0-or-later
// The workout templates of the app (ADR 0174): the format, the resolver and the template at a length
// as a ridrs workout, from @ridrs/workout, and the built-in templates from the ridrs library. In the
// sources it imports them as they are (Node runs the TypeScript for the tests and the study); the
// build replaces this file with a bundle for the browser (scripts/template.mjs).

export * from '../../../../packages/workout/src/template/index.ts';

import recoverySpinUps from '../../../../plugins/library-ridrs/resources/workouts/recovery-spin-ups.template.json' with { type: 'json' };
import gentleWaves from '../../../../plugins/library-ridrs/resources/workouts/gentle-waves.template.json' with { type: 'json' };
import longEndurance2x50 from '../../../../plugins/library-ridrs/resources/workouts/long-endurance-2x50.template.json' with { type: 'json' };
import tractorDiesel from '../../../../plugins/library-ridrs/resources/workouts/tractor-diesel.template.json' with { type: 'json' };
import halfHourTwice from '../../../../plugins/library-ridrs/resources/workouts/half-hour-twice.template.json' with { type: 'json' };
import sweetSpot3x12 from '../../../../plugins/library-ridrs/resources/workouts/sweet-spot-3x12.template.json' with { type: 'json' };
import dieselAndPunch from '../../../../plugins/library-ridrs/resources/workouts/diesel-and-punch.template.json' with { type: 'json' };
import threshold3x15 from '../../../../plugins/library-ridrs/resources/workouts/threshold-3x15.template.json' with { type: 'json' };
import hourPowerPeak from '../../../../plugins/library-ridrs/resources/workouts/hour-power-peak.template.json' with { type: 'json' };
import lactateShuttle from '../../../../plugins/library-ridrs/resources/workouts/lactate-shuttle.template.json' with { type: 'json' };
import vo2max4x4 from '../../../../plugins/library-ridrs/resources/workouts/vo2max-4x4.template.json' with { type: 'json' };
import oxygenThief from '../../../../plugins/library-ridrs/resources/workouts/oxygen-thief.template.json' with { type: 'json' };
import vo2max3015 from '../../../../plugins/library-ridrs/resources/workouts/vo2max-30-15.template.json' with { type: 'json' };
import heartbreaker4020 from '../../../../plugins/library-ridrs/resources/workouts/heartbreaker-40-20.template.json' with { type: 'json' };
import theAggressor from '../../../../plugins/library-ridrs/resources/workouts/the-aggressor.template.json' with { type: 'json' };
import racePrimer from '../../../../plugins/library-ridrs/resources/workouts/race-primer.template.json' with { type: 'json' };

/** The templates the website offers at every length: the built-ins with a range (not the FTP test). */
export const TEMPLATE_FILES = [recoverySpinUps, gentleWaves, longEndurance2x50, tractorDiesel, halfHourTwice, sweetSpot3x12, dieselAndPunch, threshold3x15, hourPowerPeak, lactateShuttle, vo2max4x4, oxygenThief, vo2max3015, heartbreaker4020, theAggressor, racePrimer];
