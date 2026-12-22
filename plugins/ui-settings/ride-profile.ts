// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  athleteProfileChangedEvent,
  type DataSource,
  type AthleteProfile,
  type RideAthlete,
} from '@ridrs/contracts';
import type { PluginContext } from '@ridrs/contracts';

/** What a ride uses of a source's profile: the values that change the ride, never the name. */
export function rideAthleteOf(source: DataSource<AthleteProfile>): RideAthlete {
  const { ftp, weight } = source.data ?? {};
  return {
    provider: source.provider,
    ...(ftp === undefined ? {} : { ftp }),
    ...(weight === undefined ? {} : { weight }),
  };
}

/** The recorded profile is restored during continuation. After finishing, send today's values
 * again even when the selected source did not change. */
export function profileHandover(ctx: PluginContext) {
  let last: RideAthlete | undefined;
  return (source: DataSource<AthleteProfile>, force: boolean) => {
    const next = rideAthleteOf(source);
    if (
      !force &&
      last &&
      last.provider === next.provider &&
      last.ftp === next.ftp &&
      last.weight === next.weight
    )
      return;
    last = next;
    ctx.inputs.accept(athleteProfileChangedEvent, next);
  };
}
