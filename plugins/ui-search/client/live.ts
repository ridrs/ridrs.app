// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DEFAULT_PROVIDER, routeOfferState, trainingHistoryRoutesService, trainingHistoryState,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useAthleteProfile, useStateEntries, useWorkoutLibraries } from '@ridrs/ui-sdk/react';
import { defaultPowerZones } from '@ridrs/workout';
import { useEffect, useMemo } from 'react';
import { courses, session } from './training.ts';

export function useCatalogue(ctx: UiContext) {
  const athlete = useAthleteProfile(ctx);
  const offers = useStateEntries(ctx, routeOfferState);
  const libraries = useWorkoutLibraries(ctx);
  const history = useStateEntries(ctx, trainingHistoryState).get(DEFAULT_PROVIDER);
  const rides = history?.status === 'ready' ? history.data?.workouts : undefined;
  const needsIndex = rides?.some((ride) => !ride.worlds);
  useEffect(() => {
    if (needsIndex) ctx.call(trainingHistoryRoutesService, {}).catch((error: unknown) =>
      ctx.logger.warn(`Cannot index the local routes: ${String(error)}`));
  }, [ctx, needsIndex]);
  const routes = useMemo(() => courses([...offers.values()], athlete, rides), [offers, athlete, rides]);
  const workouts = useMemo(() => [...libraries.values()].flatMap((source) =>
    (source.data?.workouts ?? []).map((entry) => session(source.provider, source.label, entry, athlete))
  ), [libraries, athlete]);
  const countries = [...new Set(routes.flatMap(({ offer }) => offer.tags.country ? [offer.tags.country] : []))].sort();
  return {
    routes, workouts, countries, history: !!history, incomplete: !!history && (!rides || needsIndex),
    ftp: athlete?.ftp, zones: athlete?.ftp ? (athlete.powerZones ?? defaultPowerZones()).length : 0,
  };
}
