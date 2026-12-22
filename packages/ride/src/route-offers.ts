// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RouteOffer } from '@ridrs/contracts';

/** Routes that can play with the network disconnected, including every video along a GPX. */
export function offlineRoutes(offers: readonly RouteOffer[]): ReadonlySet<string> {
  const local = new Set(
    offers
      .filter(({ availability }) => availability.state === 'ready' && !availability.streamed)
      .map(({ id }) => id),
  );
  return new Set(
    offers
      .filter(
        ({ id, videos }) =>
          local.has(id) &&
          (!videos ||
            (videos.count === (videos.offers?.length ?? 0) &&
              (videos.offers ?? []).every((key) => local.has(key)))),
      )
      .map(({ id }) => id),
  );
}

/** The selected video or the videos of a GPX in riding order. Each video contributes
 * one share of progress, including those already saved before the rider pressed Download. */
export function routeStreamInfo(offer: RouteOffer | undefined, offers: readonly RouteOffer[]) {
  const videos = offer?.videos?.offers?.map((key) => offers.find(({ id }) => id === key)) ?? [
    offer,
  ];
  const streams = videos.flatMap((each) => (each?.stream ? [each.stream] : []));
  const saving = streams.some((stream) => stream.saving !== undefined);
  const completed = videos.map((each) => {
    const availability = each?.availability;
    if (availability?.state === 'ready' && !availability.streamed) return 1;
    if (availability?.state === 'fetching' && !each?.stream)
      return availability.received / availability.size;
    return each?.stream?.saving ?? 0;
  });
  return {
    connecting: videos.some(
      (each) =>
        each?.stream &&
        (each.availability.state === 'fetching' || each.availability.state === 'importing'),
    ),
    height: streams[0]?.height,
    health: streams.find(({ status }) => status)?.status,
    cached: streams.length > 0 && streams.every((info) => info.cached),
    saving: saving ? completed.reduce((sum, part) => sum + part, 0) / completed.length : undefined,
    saveFailed: streams.find((info) => info.saveFailed)?.saveFailed,
    unavailable: videos.some((each) => each?.stream && each.availability.state === 'failed'),
  };
}

/** The offers the UI lists as routes of their own: all but those offered only for routes (ADR 0176). */
export function listedOffers<Offer extends Pick<RouteOffer, 'onlyInRoutes'>>(
  offers: Iterable<Offer>,
): Offer[] {
  return [...offers].filter((offer) => offer.onlyInRoutes !== true);
}

/**
 * The availability at the time of a ride request. A new failure ends the wait, while
 * the failure that led the rider to retry does not.
 */
export type StreamStart = ReadonlyMap<string, RouteOffer['availability']>;

/** Start Ride needs the route itself. A direct start without a briefing can also wait
 * for its videos by passing the available offers (ADR 0201). */
export function streamStart(
  offer: Pick<RouteOffer, 'id' | 'availability' | 'videos'>,
  offers: readonly Pick<RouteOffer, 'id' | 'availability' | 'streamable'>[] = [],
): StreamStart {
  const missing = new Map<string, RouteOffer['availability']>();
  if (offer.availability.state !== 'ready') missing.set(offer.id, offer.availability);
  for (const key of offer.videos?.offers ?? []) {
    const video = offers.find(({ id }) => id === key);
    if (video && video.streamable === true && video.availability.state !== 'ready')
      missing.set(key, video.availability);
  }
  return missing;
}

/**
 * Where a streaming Go stands: `waiting` while the route or a video is still coming, `failed` if
 * the route itself could not come, else `ready`. A video that could not come leaves its stretch to
 * the road, as one that was never loaded (ADR 0159).
 */
export function streamStartState(
  routeKey: string,
  started: StreamStart,
  offers: readonly Pick<RouteOffer, 'id' | 'availability'>[],
): 'waiting' | 'ready' | 'failed' {
  let waiting = false;
  for (const [key, before] of started) {
    const now = offers.find(({ id }) => id === key)?.availability;
    const done =
      now === undefined ||
      now.state === 'ready' ||
      (now !== before && (now.state === 'failed' || now.state === 'fetchable'));
    if (!done) waiting = true;
    else if (key === routeKey && now?.state !== 'ready') return 'failed';
  }
  return waiting ? 'waiting' : 'ready';
}
