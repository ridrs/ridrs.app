// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RouteOffer } from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { loadDownloadedRoute, prepareVideo } from '@ridrs/video-playback';
import { useEffect } from 'react';

/** The videos of a route on the device (ADR 0155): their offers' keys and files, in the order of the route. */
export function videosOnDevice(
  offer: RouteOffer | undefined,
  offers: readonly RouteOffer[],
): [string, Readonly<Record<string, string>>][] {
  return (offer?.videos?.offers ?? []).flatMap((key) => {
    const availability = offers.find(({ id }) => id === key)?.availability;
    return availability?.state === 'ready' && availability.files ? [[key, availability.files] as [string, Record<string, string>]] : [];
  });
}

/**
 * Readies the videos of the chosen route on the device while the briefing is open (ADR 0161): a
 * video downloaded from YouTube gets its fragment index read, so that the ride starts with it.
 * One after the other, in the order of the route; again for a video that came since.
 */
export function useReadiedVideos(ctx: UiContext, offer: RouteOffer | undefined, offers: readonly RouteOffer[]): void {
  const signature = JSON.stringify(videosOnDevice(offer, offers));
  useEffect(() => {
    const videos = JSON.parse(signature) as [string, Record<string, string>][];
    let current = true;
    void (async () => {
      for (const [key, files] of videos) {
        if (!current) return;
        try {
          await prepareVideo((await loadDownloadedRoute(key, files)).videoUrl);
        } catch (error) {
          ctx.logger.warn(`The video "${key}" could not be readied for the ride`, error);
        }
      }
    })();
    return () => {
      current = false;
    };
  }, [ctx, signature]);
}
