// SPDX-License-Identifier: AGPL-3.0-or-later

import { hostContracts } from './contracts.ts';
import { headlessOnly, nativeOnly } from './selection.ts';

export { hostContracts };

/**
 * Plugins that are bundled but not started in the app: the console output is for headless use;
 * the gauge HUD (`ui-hud-gauges`) takes the place of the plain HUD and shows power, heart rate,
 * cadence, speed, distance and the gradient itself, so the plain HUD and those widgets would
 * only repeat it. It also shows the virtual gear in its cadence gauge and shifts with the keys, in
 * place of the gear widget, and takes the ERG target's keys; the target power is not shown (the
 * dispatching widget that shows the gear or the target is not started; the target power plugin
 * still gives the ERG button), nor is the power-to-heart-rate ratio.
 */
export const nativeProfile = {
  ...hostContracts,
  disabledPlugins: headlessOnly,
} as const;

/** The Node host uses the same contracts, including those with no local provider. */
export const headlessProfile = {
  ...hostContracts,
  disabledPlugins: nativeOnly,
} as const;
