// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AthleteProfile, type CompletedWorkout, type LibraryWorkout, listedOffers,
  offlineRoutes, type RideWorld, type RouteOffer, type Workout,
} from '@ridrs/contracts';
import { routeEstimator, hillyRoute, type RouteEstimate } from '@ridrs/ride';
import { chartWorkout, workoutMetrics } from '@ridrs/workout';
import type { ResultKind } from './catalogue.ts';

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
  readonly label: string;
  readonly id: string;
  readonly goal: Workout['focus'];
  readonly load: number | undefined;
  readonly zones: number[];
}

export type Training = Course | Session;
export interface Filters {
  readonly minutes?: number;
  readonly terrain?: 'flat' | 'hilly';
  readonly country?: string;
  readonly distance?: number;
  readonly ascent?: number;
  readonly grade?: number;
  readonly history?: 'ridden' | 'new';
  readonly offline?: boolean;
  readonly goal?: Workout['focus'];
  readonly load?: 'low' | 'medium' | 'high';
  readonly zone?: number;
}

const courseKey = ({ landscape, route }: RideWorld) => JSON.stringify([landscape, route]);

/** Local history comes oldest first. A ride may visit more than one course. */
export function courses(
  offers: readonly RouteOffer[], athlete: AthleteProfile | undefined, rides: readonly CompletedWorkout[] | undefined,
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
      kind: 'route', name: offer.title, offer, estimate, seconds: estimate.seconds,
      offline: local.has(offer.id),
      video: offer.kind === 'video' ? 100 : Math.round((offer.videos?.share ?? 0) * 100),
      last: latest.get(courseKey(offer.world)) ?? (complete ? null : undefined),
    };
  });
}

/** Use the chart's time in zones, including ramps and repeats. Provider summaries cover unstructured workouts. */
export function session(provider: string, label: string, entry: LibraryWorkout, athlete?: AthleteProfile): Session {
  const workout = chartWorkout(entry);
  const metrics = workout && workoutMetrics(workout, athlete);
  const load = metrics?.trainingLoad ?? entry.trainingLoad;
  return {
    kind: 'workout', id: entry.id, provider, label, name: entry.name, goal: workout?.focus,
    seconds: entry.durationSeconds ?? metrics?.durationSeconds,
    load: load === undefined ? undefined : Math.round(load),
    zones: metrics?.timeInZones?.flatMap((seconds, index) => seconds > 0 ? [index + 1] : []) ?? [],
  };
}

function matches(item: Training, f: Filters): boolean {
  if (f.minutes !== undefined && (!item.seconds || item.seconds > f.minutes * 60)) return false;
  if (item.kind === 'workout') {
    const load = item.load === undefined ? undefined : item.load <= 50 ? 'low' : item.load <= 100 ? 'medium' : 'high';
    return (!f.goal || f.goal === item.goal) && (!f.load || f.load === load) && (!f.zone || item.zones.includes(f.zone));
  }
  const { offer, estimate, last } = item;
  return (!f.terrain || (f.terrain === 'hilly') === hillyRoute(offer))
    && (!f.country || f.country === offer.tags.country)
    && (!f.distance || offer.distance <= f.distance * 1000)
    && (!f.ascent || offer.ascent <= f.ascent)
    && (!f.grade || (estimate.uphill !== undefined && estimate.uphill <= f.grade))
    && (!f.offline || item.offline)
    && (!f.history || (f.history === 'new' ? last === null : !!last));
}

export function findTraining(items: readonly Training[], query: string, kind: ResultKind | undefined, filters: Filters) {
  const needle = query.trim().toLowerCase();
  const found = items.filter((item) => (!kind || item.kind === kind)
    && item.name.toLowerCase().includes(needle) && matches(item, filters));
  return found.sort((a, b) => {
    if (filters.history === 'ridden' && a.kind === 'route' && b.kind === 'route') {
      const byDate = (b.last?.startedAt ?? 0) - (a.last?.startedAt ?? 0);
      if (byDate) return byDate;
    }
    if (filters.minutes && a.seconds !== b.seconds) return (b.seconds ?? 0) - (a.seconds ?? 0);
    return a.name.localeCompare(b.name);
  });
}
