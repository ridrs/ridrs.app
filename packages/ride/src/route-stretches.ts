// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Track } from './route-track.ts';
import { projectOnRoute, type VideoStretch } from './route-video.ts';

/**
 * The stretches of a route that its videos cover, as a downloaded route's `segments.json` lists
 * them (ADR 0153, ADR 0155), and their ends placed on the route's own line (ADR 0157). Moved here
 * from the route world so that the same-view tool (ADR 0165) maps a metre to a video's second as
 * the route world does.
 */

export const ROUTE_STRETCHES = Object.freeze({
  /** m of the route either way, at least, within which a stretch's end is looked for at its point. */
  align: 500,
  /** Of the route's distance there, the part either way within which it is looked for, beyond `align`. */
  alignShare: 0.01,
  /** m beside the route beyond which a stretch's point is not on it. */
  alignOff: 50,
});

/** A stretch of the route covered by a video, as `segments.json` lists it. */
export interface RouteStretch extends VideoStretch {
  /** The key of the video's offer in `route.offer`. */
  readonly offer: string;
  /** [longitude, latitude] where the stretch begins and where the next one does, as the source says. */
  readonly at?: readonly [number, number];
  readonly endAt?: readonly [number, number];
}

/**
 * The key of a stretch's video in `route.offer`: a video of the route's own source, which names
 * its offers `<source>/<id>` as it names the route's.
 */
export function videoOfferOf(route: string, video: string): string {
  const slash = route.lastIndexOf('/');
  return slash < 0 ? video : `${route.slice(0, slash + 1)}${video}`;
}

/**
 * The stretches of `segments.json` that a video covers, in the order of the route; none where the
 * file is not as `download-route-gpx` writes it. A stretch without a video, or without its seconds,
 * is road.
 */
export function parseStretches(route: string, text: string): RouteStretch[] {
  const body = JSON.parse(text) as { format?: unknown; segments?: unknown };
  if (body.format !== 'ridrs-route-segments' || !Array.isArray(body.segments)) return [];
  const segments = (body.segments as Record<string, unknown>[])
    .filter((segment) => typeof segment?.from_m === 'number')
    .sort((a, b) => (a.from_m as number) - (b.from_m as number));
  return segments.flatMap((segment, i) => {
    const { from_m: from, to_m: to, video, t_from_s: videoFrom, t_to_s: videoTo } = segment;
    if (
      !(
        typeof from === 'number' &&
        typeof to === 'number' &&
        to > from &&
        typeof video === 'string' &&
        typeof videoFrom === 'number' &&
        typeof videoTo === 'number' &&
        videoTo > videoFrom
      )
    )
      return [];
    const at = pointOf(segment.at);
    const endAt = pointOf(segments[i + 1]?.at);
    return [
      {
        from,
        to,
        videoFrom,
        videoTo,
        offer: videoOfferOf(route, video),
        ...(at ? { at } : {}),
        ...(endAt ? { endAt } : {}),
      },
    ];
  });
}

/** A `[longitude, latitude]` of `segments.json`; none for anything else. */
function pointOf(value: unknown): readonly [number, number] | undefined {
  return Array.isArray(value) &&
    value.length === 2 &&
    value.every((x) => typeof x === 'number' && Number.isFinite(x))
    ? [value[0] as number, value[1] as number]
    : undefined;
}

/**
 * The distance of a stretch's end on the route's own line (section 7 of the plan): the source
 * measures its metres on a simpler line than the GPX, so its point is projected onto the route
 * near them. The metres as they are where there is no point or it is not on the route there.
 */
function alignedAt(
  track: Track,
  metres: number,
  point: readonly [number, number] | undefined,
): number {
  if (!point) return metres;
  const reach = Math.max(ROUTE_STRETCHES.align, metres * ROUTE_STRETCHES.alignShare);
  const found = projectOnRoute(
    track,
    { longitude: point[0], latitude: point[1] },
    Math.max(0, metres - reach),
    metres + reach,
  );
  return found && found.off <= ROUTE_STRETCHES.alignOff ? found.distance : metres;
}

/** The stretches with their ends where their points lie on the route's line (ADR 0157). */
export function alignStretches(track: Track, stretches: readonly RouteStretch[]): RouteStretch[] {
  return stretches.flatMap((stretch) => {
    const from = alignedAt(track, stretch.from, stretch.at);
    const to = Math.min(track.length, alignedAt(track, stretch.to, stretch.endAt));
    return to > from ? [{ ...stretch, from, to }] : [];
  });
}
