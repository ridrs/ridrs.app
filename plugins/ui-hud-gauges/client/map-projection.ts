// SPDX-License-Identifier: AGPL-3.0-or-later

import type { OtherVideoTrack } from './ride-route.ts';
import type { OtherMapTrack, Place, Point } from './route.ts';
import { fitPlaces, type MeasuredPlace, pickMapTarget, polyline } from './route.ts';

/** Points of the track the map draws at most: enough for its size, cheap to redraw. */
export const MAX_POINTS = 400;
export const BIG_MAP = { width: 800, height: 500, pad: 36 } as const;

/** A free ride uses the neighbouring tracks for the bounds. */
export function projectOverview(
  track: readonly MeasuredPlace[],
  others: readonly OtherVideoTrack[],
) {
  const basis = track.length ? track : others.flatMap((video) => video.places);
  const project = fitPlaces(basis, BIG_MAP.width, BIG_MAP.height, BIG_MAP.pad);
  return {
    project,
    hasTrack: basis.length > 0,
    points: track.map(project),
    otherLines: others.map((video) => ({
      id: video.id,
      points: polyline(video.places.map(project)),
    })),
  };
}

/** SVG preserveAspectRatio centres the map inside its element. Hit distances
 * stay in screen pixels, independent of the width of the letterbox. */
export function pickOverview<W>(
  event: { clientX: number; clientY: number },
  box: { width: number; height: number; left: number; top: number },
  project: (place: Place) => Point,
  measured: readonly MeasuredPlace[] | undefined,
  others: readonly OtherMapTrack<W>[],
) {
  if (box.width <= 0 || box.height <= 0) return undefined;
  const scale = Math.min(box.width / BIG_MAP.width, box.height / BIG_MAP.height);
  const padX = (box.width - BIG_MAP.width * scale) / 2;
  const padY = (box.height - BIG_MAP.height * scale) / 2;
  return pickMapTarget(
    { x: event.clientX - box.left, y: event.clientY - box.top },
    (place) => {
      const p = project(place);
      return { x: padX + p.x * scale, y: padY + p.y * scale };
    },
    measured,
    others,
  );
}
