// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityTeleportRequestedEvent,
  activityWorldRequestedEvent,
  type RideWorld,
  type RouteOffer,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useCallback, useEffect, useState } from 'react';
import { isMapKey } from './map-key.ts';
import { useOtherVideoTracks } from './ride-route.ts';
import type { PickedMapTarget } from './route.ts';

export function useMapControls(
  ctx: UiContext,
  container: HTMLElement | undefined,
  offer: RouteOffer | undefined,
  hasVideos: boolean,
  entry: number,
  offset: number,
) {
  const [maximized, setMaximized] = useState(false);
  const closeMap = useCallback(() => setMaximized(false), []);
  const canOpenMap = offer !== undefined || hasVideos;
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!isMapKey(event) || container?.closest('[inert]')) return;
      if (!canOpenMap && !maximized) return;
      event.preventDefault();
      setMaximized((was) => !was);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [container, canOpenMap, maximized]);

  useEffect(() => {
    if (!maximized) return undefined;
    return ctx.onBack(closeMap);
  }, [ctx, maximized, closeMap]);

  const others = useOtherVideoTracks(ctx, offer?.id, maximized);

  const onPickMapTarget = useCallback(
    (picked: PickedMapTarget<RideWorld>) => {
      if (picked.kind === 'other') {
        ctx.events.publish(activityWorldRequestedEvent, {
          world: { ...picked.world, entry: picked.distance },
        });
        return;
      }
      if (offer && entry > 0 && picked.distance < offset) {
        ctx.events.publish(activityWorldRequestedEvent, {
          world: { ...offer.world, entry: picked.distance },
        });
        return;
      }
      ctx.events.publish(activityTeleportRequestedEvent, {
        distance: Math.max(0, picked.distance - offset),
      });
    },
    [ctx, offer, entry, offset],
  );

  return { others, maximized, closeMap, onPickMapTarget, expand: () => setMaximized(true) };
}
