// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AthleteProfile, RouteOffer } from '@ridrs/contracts';
import { REFINEMENT_RIDER, steadySpeed } from './refinement.ts';

export interface RouteEstimate {
  readonly seconds?: number;
  /** Mean positive grade of the rising stretches of the sampled profile, in percent. */
  readonly uphill?: number;
  /** No power for a catalogue duration or an open course. */
  readonly watts?: number;
}

/**
 * Free riding at endurance effort. Reuse speeds across a catalogue for this rider alone.
 * A hundredth of a percentage point is finer than the precision of the displayed grades.
 */
export function routeEstimator(athlete?: AthleteProfile) {
  const watts = Math.max(1, Math.round((athlete?.ftp ?? 200) * 0.7));
  const rider = { ...REFINEMENT_RIDER, mass: (athlete?.weight ?? 75) + 10 };
  const speeds = new Map<number, number>();
  const speed = (gradient: number) => {
    const key = Math.round(gradient * 10_000);
    const known = speeds.get(key);
    if (known !== undefined) return known;
    const value = steadySpeed(watts, key / 10_000, rider);
    speeds.set(key, value);
    return value;
  };

  return (offer: RouteOffer): RouteEstimate => {
    const { distance, ascent, duration, sparkline } = offer;
    const timed = distance > 0 && (offer.kind !== 'world' || duration !== undefined);
    const model = timed && (athlete?.ftp !== undefined || duration === undefined);
    let seconds = 0;
    let rising = 0;
    let gain = 0;
    if (distance > 0 && sparkline && sparkline.length > 1) {
      const metres = distance / (sparkline.length - 1);
      for (let i = 1; i < sparkline.length; i++) {
        const rise = (sparkline[i] ?? 0) - (sparkline[i - 1] ?? 0);
        if (rise > 0) {
          gain += rise;
          rising += metres;
        }
        if (model) seconds += metres / speed(rise / metres);
      }
    } else if (model) {
      // Without a profile, distribute the total climb over the route.
      seconds = distance / speed(ascent / distance);
    }
    return {
      ...(model ? { seconds, watts } : duration ? { seconds: duration } : {}),
      ...(rising ? { uphill: (100 * gain) / rising } : distance && !ascent ? { uphill: 0 } : {}),
    };
  };
}

/** Ride and Search share the same threshold of ten metres climbed per kilometre. */
export const hillyRoute = (offer: RouteOffer) =>
  offer.distance > 0 && offer.ascent >= offer.distance / 100;
