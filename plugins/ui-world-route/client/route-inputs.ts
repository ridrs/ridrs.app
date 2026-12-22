// SPDX-License-Identifier: AGPL-3.0-or-later

import { type ActivityState, activityWorldRequestedEvent } from '@ridrs/contracts';
import { gradientAt } from '@ridrs/ride';
import type { UiContext } from '@ridrs/ui-sdk';
import type { VideoGap } from './gap-hud.tsx';
import { isRoadWindowKey, type RoadWindowLink } from './road-window.ts';
import type { RiddenRoute, RouteFrame } from './route-frame.ts';

export function bindRoadWindow(roadWindow: RoadWindowLink) {
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isRoadWindowKey(event)) return;
    event.preventDefault();
    roadWindow.toggle();
  };
  document.addEventListener('keydown', onKeyDown);

  return () => document.removeEventListener('keydown', onKeyDown);
}

type Ride = {
  running: boolean;
  session: string | undefined;
  edition: Extract<ActivityState, { state: 'running' }>['world'];
};
/** Recheck the live ride and decoder when the rider actually requests the skip. */
export function gapInput(
  ctx: UiContext,
  route: RiddenRoute,
  ride: () => Ride,
  availability: (key: string) => 'ready' | 'loading' | 'failed',
  { missing, videos, distance }: RouteFrame,
): VideoGap | undefined {
  if (!missing) return undefined;
  const next = videos.find((v) => v.piece.from === missing.to_m);
  const following = !!next && availability(next.key) !== 'failed';
  const { session, edition } = ride();
  const road = edition?.road;
  const canSkip = () =>
    next &&
    availability(next.key) === 'ready' &&
    ride().running &&
    ride().session === session &&
    ride().edition?.road?.revision === road?.revision &&
    road?.gaps.some(([a, b]) => a === missing.from_m && b === missing.to_m);
  return {
    metres: Math.ceil(missing.to_m - distance),
    end: missing.to_m,
    following,
    skip: canSkip()
      ? () => {
          if (!session || !road || !canSkip()) return;
          ctx.events.publish(activityWorldRequestedEvent, {
            skip: {
              route: route.id,
              revision: road.revision,
              sessionId: session,
              to: missing.to_m,
              gradients: Array.from({ length: 21 }, (_, i) =>
                gradientAt(route.track, missing.to_m + i),
              ),
            },
          });
        }
      : undefined,
  };
}
