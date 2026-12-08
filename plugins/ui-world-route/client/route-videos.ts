// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  plausibleTrack,
  projectVideoOnRoute,
  routeVideoTimeAt,
  type Track,
  type VideoOnRoute,
  type VideoStretch,
} from '@ridrs/ride';
import { loadDownloadedRoute, parseGpx, type VideoRoute } from '@ridrs/video-playback';

/**
 * The videos along a route (plans/routen-mit-videos.md, phase 3, ADR 0155): which stretch of the
 * route a video covers, which of them are on the device, and what the route world shows where.
 */

/** The file of a downloaded route that lists its stretches (ADR 0153, `download-route-gpx`). */
export const SEGMENTS_FILE = 'segments.json';

/** A stretch of the route covered by a video, as `segments.json` lists it. */
export interface RouteStretch extends VideoStretch {
  /** The key of the video's offer in `route.offer`. */
  readonly offer: string;
}

export const ROUTE_VIDEOS = Object.freeze({
  /** m ahead within which a video is opened before its stretch, at least (section 5 of the plan). */
  preloadDistance: 2000,
  /** s ahead at the rider's speed within which a video is opened before its stretch, at least. */
  preloadSeconds: 90,
  /** m ahead within which the route world says that a video comes. */
  hintWithin: 5000,
  /** s the picture takes to fade between a video and the road (D5 of the plan). */
  fade: 0.5,
});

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
  return body.segments
    .flatMap((segment: Record<string, unknown>) => {
      const { from_m: from, to_m: to, video, t_from_s: videoFrom, t_to_s: videoTo } = segment;
      return typeof from === 'number' &&
        typeof to === 'number' &&
        to > from &&
        typeof video === 'string' &&
        typeof videoFrom === 'number' &&
        typeof videoTo === 'number' &&
        videoTo > videoFrom
        ? [{ from, to, videoFrom, videoTo, offer: videoOfferOf(route, video) }]
        : [];
    })
    .sort((a, b) => a.from - b.from);
}

/** A stretch whose video is on the device, placed on the route. */
export interface PlacedVideo {
  readonly stretch: RouteStretch;
  readonly video: VideoRoute;
  readonly onRoute: VideoOnRoute;
}

/**
 * The video of a stretch from its downloaded package, placed on the route (section 4 of the plan):
 * its track, repaired where it is implausible like a video route's (ADR 0063), projected onto the
 * route's. A track's time 0 lies at the package's start frame of the video.
 */
export async function placeVideo(
  track: Track,
  stretch: RouteStretch,
  files: Readonly<Record<string, string>>,
): Promise<PlacedVideo> {
  const video = await loadDownloadedRoute(stretch.offer, files);
  const response = await fetch(video.gpxUrl);
  if (!response.ok) throw new Error(`The track of the video "${stretch.offer}" cannot be read (${response.status})`);
  const { track: filmed } = plausibleTrack(parseGpx(await response.text()));
  const offset = (video.startFrame - 1) / video.framerate;
  const points = filmed.points.map((point) => ({ ...point, time: point.time + offset }));
  return { stretch, video, onRoute: projectVideoOnRoute(track, points, stretch) };
}

/** What the route world shows at a distance: a video at a second of it, or the road. */
export type Shown =
  | { readonly showing: 'video'; readonly placed: PlacedVideo; readonly time: number }
  | { readonly showing: 'road' };

/** What the route world shows at `distance` m: the video of the stretch there, where it is on the device. */
export function shownAt(videos: readonly PlacedVideo[], distance: number): Shown {
  const placed = videos.find(({ stretch }) => distance >= stretch.from && distance < stretch.to);
  return placed ? { showing: 'video', placed, time: routeVideoTimeAt(placed.onRoute, distance) } : { showing: 'road' };
}

/** m from `distance` to the next video on the device ahead, within the hint's reach; none beyond it. */
export function nextVideoIn(videos: readonly PlacedVideo[], distance: number): number | undefined {
  const next = videos.find(({ stretch }) => stretch.from > distance);
  const ahead = next ? next.stretch.from - distance : undefined;
  return ahead !== undefined && ahead <= ROUTE_VIDEOS.hintWithin ? ahead : undefined;
}

/** The videos to have open at `distance` m and `speed` m/s: the one there and those soon ahead. */
export function videosToOpen(videos: readonly PlacedVideo[], distance: number, speed: number): PlacedVideo[] {
  const reach = Math.max(ROUTE_VIDEOS.preloadDistance, Math.max(0, speed) * ROUTE_VIDEOS.preloadSeconds);
  return videos.filter(({ stretch }) => stretch.to > distance && stretch.from <= distance + reach);
}
