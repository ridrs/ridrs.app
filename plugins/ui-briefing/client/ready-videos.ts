// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type RouteJunction,
  type RouteOffer,
  type RouteReversal,
  routeJunctionsState,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useStateEntries } from '@ridrs/ui-sdk/react';
import { loadDownloadedRoute, prepareVideo } from '@ridrs/video-playback';
import { useEffect } from 'react';

/** The videos of a route on the device (ADR 0155): their offers' keys and files, in the order of the route. */
export function videosOnDevice(
  offer: RouteOffer | undefined,
  offers: readonly RouteOffer[],
): [string, Readonly<Record<string, string>>][] {
  return (offer?.videos?.offers ?? []).flatMap((key) => {
    const availability = offers.find(({ id }) => id === key)?.availability;
    return availability?.state === 'ready' && availability.files
      ? [[key, availability.files] as [string, Record<string, string>]]
      : [];
  });
}

/**
 * The videos a ride on a video route can turn onto at its junctions (ADR 0169), in the order of
 * the junctions: those on the device, each once.
 */
export function turnTargetsOnDevice(
  junctions: readonly RouteJunction[],
  offers: readonly RouteOffer[],
  reversals: readonly RouteReversal[] = [],
): [string, Readonly<Record<string, string>>][] {
  const keys = [
    ...new Set([
      ...junctions.flatMap(({ options }) => options.map((option) => option.offer)),
      ...reversals.map((reversal) => reversal.offer),
    ]),
  ];
  return keys.flatMap((key) => {
    const availability = offers.find(({ id }) => id === key)?.availability;
    return availability?.state === 'ready' && availability.files
      ? [[key, availability.files] as [string, Record<string, string>]]
      : [];
  });
}

/**
 * Readies the videos of the chosen route on the device while the briefing is open (ADR 0161): a
 * video downloaded from YouTube gets its fragment index read, so that the ride starts with it.
 * One after the other, in the order of the route; again for a video that came since. Then the
 * videos the ride can turn onto at the route's junctions (ADR 0169) or turn round onto (ADR 0170):
 * a way is offered only once its video is readied.
 */
export function useReadiedVideos(
  ctx: UiContext,
  offer: RouteOffer | undefined,
  offers: readonly RouteOffer[],
): void {
  const junctions = useStateEntries(ctx, routeJunctionsState);
  const found = offer ? junctions.get(offer.id) : undefined;
  const along = videosOnDevice(offer, offers);
  if (
    offer?.kind === 'video' &&
    offer.availability.state === 'ready' &&
    offer.availability.streamed &&
    offer.availability.files
  ) {
    along.unshift([offer.id, offer.availability.files]);
  }
  const signature = JSON.stringify([
    ...along.map(([key, files]) => {
      const availability = offers.find(({ id }) => id === key)?.availability;
      const warm = availability?.state === 'ready' && availability.streamed;
      return { key, files, ...(warm ? { start: offer?.videos?.starts?.[key] ?? null } : {}) };
    }),
    ...turnTargetsOnDevice(found?.junctions ?? [], offers, found?.reversals ?? []).map(
      ([key, files]) => ({ key, files }),
    ),
  ]);
  useEffect(() => {
    const videos = JSON.parse(signature) as {
      key: string;
      files: Record<string, string>;
      start?: number | null;
    }[];
    const controller = new AbortController();
    void (async () => {
      for (const { key, files, start } of videos) {
        if (controller.signal.aborted) return;
        try {
          const video = await loadDownloadedRoute(key, files);
          const time =
            start === null ? Math.max(0, (video.startFrame - 1) / video.framerate) : start;
          if (!controller.signal.aborted)
            await prepareVideo(video.videoUrl, time, controller.signal);
        } catch (error) {
          ctx.logger.warn(`The video "${key}" could not be readied for the ride`, error);
        }
      }
    })();
    return () => {
      controller.abort();
    };
  }, [ctx, signature]);
}
