// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AthleteProfile,
  type CompletedWorkout,
  type LibraryWorkout,
  listedOffers,
  offlineRoutes,
  type RideWorld,
  type RouteOffer,
  type Workout,
} from '@ridrs/contracts';
import { hillyRoute, type RouteEstimate, routeEstimator } from '@ridrs/ride';
import { chartWorkout, workoutMetrics } from '@ridrs/workout';
import { searchNames } from '../catalogue.ts';
import { en, type Messages } from './i18n/en.ts';

interface Match {
  readonly name: string;
  readonly seconds: number | undefined;
}

export interface Course extends Match {
  readonly kind: 'route';
  readonly offer: RouteOffer;
  readonly estimate: RouteEstimate;
  readonly offline: boolean;
  readonly video: number;
  /** null means no known ride in a complete local history. undefined means unknown. */
  readonly last: CompletedWorkout | null | undefined;
}

export interface Session extends Match {
  readonly kind: 'workout';
  readonly provider: string;
  readonly entry: LibraryWorkout;
  readonly workout: Workout | undefined;
  readonly goal: Workout['focus'];
  readonly load: number | undefined;
  readonly zones: number[];
}

export type Training = Course | Session;
export interface Bounds {
  readonly from?: number;
  readonly to?: number;
}

export interface Filters {
  readonly minutes?: Bounds;
  readonly terrain?: 'flat' | 'hilly';
  readonly country?: string;
  readonly distance?: Bounds;
  readonly ascent?: Bounds;
  readonly grade?: Bounds;
  readonly history?: 'ridden' | 'new';
  readonly offline?: boolean;
  readonly goal?: Workout['focus'];
  readonly load?: Bounds;
  readonly zone?: number;
  readonly provider?: string;
}

const courseKey = ({ landscape, route }: RideWorld) => JSON.stringify([landscape, route]);

/** Local history comes oldest first. A ride may visit more than one course. */
export function courses(
  offers: readonly RouteOffer[],
  athlete: AthleteProfile | undefined,
  rides: readonly CompletedWorkout[] | undefined,
): Course[] {
  const local = offlineRoutes(offers);
  const estimateRoute = routeEstimator(athlete);
  const latest = new Map<string, CompletedWorkout>();
  for (const ride of rides ?? []) {
    for (const world of ride.worlds ?? []) latest.set(courseKey(world), ride);
  }
  const complete = rides?.every((ride) => ride.worlds !== undefined);
  return listedOffers(offers).map((offer) => {
    const estimate = estimateRoute(offer);
    return {
      kind: 'route',
      name: offer.title,
      offer,
      estimate,
      seconds: estimate.seconds,
      offline: local.has(offer.id),
      video: offer.kind === 'video' ? 100 : Math.round((offer.videos?.share ?? 0) * 100),
      last: latest.get(courseKey(offer.world)) ?? (complete ? null : undefined),
    };
  });
}

/** Use the chart's time in zones, including ramps and repeats. Provider summaries cover unstructured workouts. */
export function session(
  provider: string,
  entry: LibraryWorkout,
  athlete?: AthleteProfile,
): Session {
  const workout = chartWorkout(entry);
  const metrics = workout && workoutMetrics(workout, athlete);
  const load = metrics?.trainingLoad ?? entry.trainingLoad;
  return {
    kind: 'workout',
    workout,
    provider,
    entry,
    name: entry.name,
    goal: workout?.focus,
    seconds: entry.durationSeconds ?? metrics?.durationSeconds,
    load: load === undefined ? undefined : Math.round(load),
    zones:
      metrics?.timeInZones?.flatMap((seconds, index) => (seconds > 0 ? [index + 1] : [])) ?? [],
  };
}

function within(value: number | undefined, bounds: Bounds | undefined, unit = 1): boolean {
  if (!bounds) return true;
  return (
    value !== undefined &&
    (bounds.from === undefined || value >= bounds.from * unit) &&
    (bounds.to === undefined || value <= bounds.to * unit)
  );
}

function matches(item: Training, f: Filters): boolean {
  if (!within(item.seconds || undefined, f.minutes, 60)) return false;
  if (item.kind === 'workout') {
    return (
      (!f.provider || item.provider === f.provider) &&
      (!f.goal || f.goal === item.goal) &&
      within(item.load, f.load) &&
      (!f.zone || item.zones.includes(f.zone))
    );
  }
  const { offer, estimate, last } = item;
  return (
    (!f.terrain || (f.terrain === 'hilly') === hillyRoute(offer)) &&
    (!f.country || f.country === offer.tags.country) &&
    within(offer.distance, f.distance, 1000) &&
    within(offer.ascent, f.ascent) &&
    within(estimate.uphill, f.grade) &&
    (!f.offline || item.offline) &&
    (!f.history || (f.history === 'new' ? last === null : !!last))
  );
}

export function findTraining<T extends Training>(
  items: readonly T[],
  query: string,
  filters: Filters,
  text: Pick<Messages, 'countries' | 'goals'> = en,
): T[] {
  const found = searchNames(
    items,
    query,
    (item) => matches(item, filters),
    (item) => {
      if (item.kind === 'route') {
        const country = item.offer.tags.country;
        return country ? [country, text.countries[country]] : [];
      }
      return [item.entry.folder, item.goal && text.goals[item.goal]];
    },
  );
  return found.sort((a, b) => {
    if (filters.history === 'ridden' && a.kind === 'route' && b.kind === 'route') {
      const byDate = (b.last?.startedAt ?? 0) - (a.last?.startedAt ?? 0);
      if (byDate) return byDate;
    }
    if (filters.minutes && a.seconds !== b.seconds) return (b.seconds ?? 0) - (a.seconds ?? 0);
    return a.name.localeCompare(b.name);
  });
}
