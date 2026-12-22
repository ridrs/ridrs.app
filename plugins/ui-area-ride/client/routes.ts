// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AthleteProfile, RouteOffer } from '@ridrs/contracts';
import { hillyRoute, offlineRoutes, routeEstimator } from '@ridrs/ride';
import type { Messages } from './i18n/index.ts';

export type Filter = 'flat' | 'hilly' | 'short' | 'favourites' | 'downloaded';

export const FILTERS: readonly Filter[] = ['flat', 'hilly', 'short', 'favourites', 'downloaded'];

const providerOf = (offer: RouteOffer) => offer.id.slice(0, offer.id.indexOf('/'));

/**
 * The offers of the app state `route.offer` in the ride page's order: by provider (the plugin id
 * that starts every offer id), then by title. Every plugin start orders them alike.
 */
export function orderOffers(offers: Iterable<RouteOffer>): RouteOffer[] {
  return [...offers].sort(
    (a, b) =>
      providerOf(a).localeCompare(providerOf(b)) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.title.localeCompare(b.title),
  );
}

/** Within a provider, its routes ridden by their GPX come before its videos (ADR 0153). */
const KIND_ORDER: Readonly<Record<RouteOffer['kind'], number>> = { route: 0, world: 1, video: 1 };

/** What a route is, as its card and details name it: a video, a GPX route or a world's route. */
export const kindName = (offer: RouteOffer, text: Messages): string =>
  offer.kind === 'video' ? text.video : offer.kind === 'route' ? text.gpxRoute : text.route;

/** How many of a GPX route's videos are on the device, and whether the missing ones can be loaded. */
export interface RouteVideos {
  readonly loaded: number;
  readonly total: number;
  /** Some are missing, can be downloaded and none of them is loading (ADR 0159). */
  readonly loadable: boolean;
  /** How many of those on the device are streamed (ADR 0178): they need the internet while riding. */
  readonly streamed: number;
}

/** The videos of a route ridden by its GPX (ADR 0155); none for any other route. */
export function routeVideos(
  offer: RouteOffer,
  offers: readonly RouteOffer[],
): RouteVideos | undefined {
  const keys = offer.videos?.offers ?? [];
  if (keys.length === 0) return undefined;
  const availabilities = keys.map((key) => offers.find(({ id }) => id === key)?.availability);
  const states = availabilities.map((availability) => availability?.state);
  return {
    loaded: states.filter((state) => state === 'ready').length,
    total: keys.length,
    loadable:
      states.some((state) => state === 'fetchable' || state === 'failed') &&
      !states.includes('fetching'),
    streamed: availabilities.filter(
      (availability) => availability?.state === 'ready' && availability.streamed,
    ).length,
  };
}

/** Whether a route was brought to this device: only such a route can be removed; a world's is always here. */
export const isDownloaded = ({ availability }: RouteOffer): boolean =>
  availability.state === 'ready' && availability.removable === true && !availability.streamed;

/** The offers that pass every chosen filter, in their order. A course without an end is not short. */
export function filterRoutes(
  offers: readonly RouteOffer[],
  filters: readonly Filter[],
  favourites: readonly string[],
  offline = offlineRoutes(offers),
  athlete?: AthleteProfile,
): RouteOffer[] {
  const estimateRoute = routeEstimator(athlete);
  return offers.filter((offer) => {
    const hilly = hillyRoute(offer);
    return filters.every((filter) => {
      switch (filter) {
        case 'flat':
          return !hilly;
        case 'hilly':
          return hilly;
        case 'short':
          return (estimateRoute(offer).seconds ?? Infinity) < 45 * 60;
        case 'favourites':
          return favourites.includes(offer.id);
        case 'downloaded':
          return isDownloaded(offer) && offline.has(offer.id);
      }
      return false;
    });
  });
}

/** A route's length as the rider reads it: `46.1 km`. */
export const formatDistance = (offer: RouteOffer, text: Messages): string =>
  `${text.km(offer.distance)} km`;

/** A route's climb as the rider reads it: `1216 m`. */
export const formatAscent = (offer: RouteOffer, text: Messages): string =>
  text.metres(offer.ascent);

/** A categorised climb's name: `HC` or `Cat 1` to `Cat 4` (ADR 0070). */
export type Climb = NonNullable<RouteOffer['climbs']>[number];
export const climbCategory = (climb: Climb, text: Messages): string =>
  text.category(climb.category);

/** A categorised climb in the route details, e.g. `Cat 1: summit 1244 m at km 14.3 · 702 m of climbing over 14.3 km at 4.9 %`. */
export function describeClimb(climb: Climb, text: Messages): string {
  return text.describeClimb(
    climbCategory(climb, text),
    climb.summit,
    text.km(climb.end),
    climb.gain,
    text.km(climb.end - climb.start),
    climb.grade,
  );
}

/** What the route details say over its picture: what it is and where, e.g. `Video · France · Grimone, part 1`. */
export function describeRoute(offer: RouteOffer, text: Messages): string {
  const { country, tour } = offer.tags;
  return [
    kindName(offer, text),
    country && (text.countries[country] ?? country),
    tour && text.part(tour.name, tour.part),
  ]
    .filter((part) => part !== undefined)
    .join(' · ');
}

/** How long a ride takes about, as the rider reads it: `about 2 h 53 min`, `about 44 min`. */
export function formatDuration(seconds: number, text: Messages): string {
  return text.about(Math.ceil(seconds / 60));
}

/** A download's size as the rider reads it: `11.2 GB`, `770 MB`. */
export function formatSize(bytes: number, text: Messages): string {
  return text.size(bytes);
}
