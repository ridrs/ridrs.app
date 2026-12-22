// SPDX-License-Identifier: Apache-2.0

import type { RideWorld } from './activity.ts';
import type { RouteOffer } from './route.ts';

// The landscape in existing offers, briefings and recordings (ADR 0265).
export const ROUTE_LANDSCAPE = 'ui-world-route/landscape';
const VIDEO_LANDSCAPE = 'ui-world-video/landscape';

export function videoWorld(route: string): RideWorld {
  return { landscape: VIDEO_LANDSCAPE, route };
}

/**
 * Resolve a world at the catalogue boundary. A route name is local to its landscape.
 * Older video worlds can also name an offer by its stable key or an unambiguous
 * local name. Leave the recorded inputs, join distance and pinned road untouched.
 */
export function routeOfferForWorld(
  world: RideWorld | null | undefined,
  offers: Iterable<RouteOffer>,
): RouteOffer | undefined {
  if (!world) return undefined;
  const legacy = world.landscape === VIDEO_LANDSCAPE && world.route !== undefined;
  let byId: RouteOffer | undefined;
  let byName: RouteOffer | undefined;
  let ambiguous = false;
  for (const offer of offers) {
    const sameRoute = offer.world.route === world.route;
    if (sameRoute && offer.world.landscape === world.landscape) return offer;
    if (!legacy || offer.kind !== 'video' || offer.onlyInRoutes) continue;
    if (offer.id === world.route) byId = offer;
    if (sameRoute) {
      if (byName) ambiguous = true;
      byName = offer;
    }
  }
  return byId ?? (ambiguous ? undefined : byName);
}
