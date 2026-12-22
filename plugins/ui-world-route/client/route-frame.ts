// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Playback, Track } from '@ridrs/ride';
import type { Terrain } from '@ridrs/road-view';
import {
  nextVideoIn,
  ROUTE_VIDEOS,
  type RouteStretch,
  shownAt,
  type VideoWindow,
  videoEndsIn,
  videosToOpen,
} from './route-videos.ts';

/** How the road and a video's canvas fade between each other (D5 of the plan). */
export const FADE = `opacity ${ROUTE_VIDEOS.fade}s linear`;

/** A route ridden here: its name, its track and the stretches its videos cover (ADR 0155). */
export interface RiddenRoute {
  readonly clock?: Playback;
  readonly id: string;
  readonly title: string;
  readonly track: Track;
  readonly stretches: readonly RouteStretch[];
  /** Where its GPX was read from: Godot and the road window read it themselves (ADR 0166). */
  readonly routeUrl: string;
  /** The terrain around the road, for its credits; Godot reads it itself. */
  readonly terrain?: Terrain;
  /** Where the terrain was read from, for the road window (ADR 0162), which reads it itself. */
  readonly terrainUrl?: string;
}

/** What the hint says: how far the next video is, or that the video ends soon (ADRs 0155, 0157). */
export type Hint = { readonly kind: 'next'; readonly km: number } | { readonly kind: 'ends' };

/** A plan for a single presentation sample. No clocks, service calls or decoder state. */
export function routeFrame(
  route: Pick<RiddenRoute, 'clock' | 'stretches'>,
  videos: readonly VideoWindow[],
  distance: number,
  speed: number,
) {
  const now = shownAt(videos, distance);
  const key =
    now.showing === 'video'
      ? now.window.placed.stretch.offer
      : route.stretches.find(({ from, to }) => distance >= from && distance < to)?.offer;
  const ahead = now.showing === 'road' ? nextVideoIn(videos, distance) : undefined;
  const missing = route.clock?.segments.find(
    (p) => p.kind === 'road' && distance >= p.from_m && distance < p.to_m,
  );
  const tenths = ahead === undefined ? undefined : Math.max(0.1, Math.round(ahead / 100) / 10);
  const next: Hint | undefined =
    tenths !== undefined
      ? { kind: 'next', km: tenths }
      : now.showing === 'video' && videoEndsIn(videos, distance) !== undefined
        ? { kind: 'ends' }
        : undefined;

  const wanted = videosToOpen(videos, distance, speed, missing?.to_m);
  return { now, key, missing, hint: next, wanted, distance, speed, videos };
}
export type RouteFrame = ReturnType<typeof routeFrame>;

/** Only adjacent pieces may hold a picture across a hard cut. */
export function canvasCut(
  previous: VideoWindow | undefined,
  current: VideoWindow,
  failed: boolean,
  since: number | undefined,
  time: number,
) {
  const meets = previous !== undefined && Math.abs(previous.piece.to - current.piece.from) < 1;
  const start = previous !== current && meets && !failed ? (since ?? time) : undefined;
  return {
    since: start,
    visible: previous === current || (start !== undefined && time - start < 2000),
  };
}
