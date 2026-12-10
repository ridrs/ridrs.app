// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFile } from 'node:fs/promises';
import {
  alignStretches,
  buildTrack,
  parseRouteLine,
  parseStretches,
  plausibleTrack,
  projectVideoOnRoute,
  routeVideoTimeAt,
  type Track,
  type VideoOnRoute,
} from '@ridrs/ride';
import { loadDownloadedRoute, parseGpx } from '@ridrs/video-playback';

/**
 * A route and a video placed on it as the route world places them (ADR 0155, ADR 0157), for the
 * same-view tool (ADR 0165): the second of the video that shows a metre of the route.
 */
export interface OpenedRoute {
  readonly track: Track;
  readonly segments: string;
  /** The route's id as its stretches name it: `<source>/<route>`. */
  readonly id: string;
}

export async function openRoute(id: string, gpx: string, segments: string): Promise<OpenedRoute> {
  const track = buildTrack(parseRouteLine(await readFile(gpx, 'utf8')).points);
  if (!track.points[0]) throw new Error('the route has no points');
  return { track, segments: await readFile(segments, 'utf8'), id };
}

/** Places a video (its files' names and URLs) on the route as the route world does. */
export async function placeVideo(
  route: OpenedRoute,
  video: { id: string; files: Record<string, string> },
): Promise<VideoOnRoute & { readonly from: number; readonly to: number }> {
  const stretches = alignStretches(route.track, parseStretches(route.id, route.segments));
  const stretch = stretches.find((s) => s.offer.endsWith(video.id));
  if (!stretch) throw new Error(`the route has no stretch of the video ${video.id}`);
  const loaded = await loadDownloadedRoute(video.id, video.files);
  const response = await fetch(loaded.gpxUrl);
  if (!response.ok) throw new Error(`${loaded.gpxUrl}: ${response.status}`);
  const { track: filmed } = plausibleTrack(parseGpx(await response.text()));
  const offset = (loaded.startFrame - 1) / loaded.framerate;
  const points = filmed.points.map((point) => ({ ...point, time: point.time + offset }));
  return {
    ...projectVideoOnRoute(route.track, points, stretch),
    from: stretch.from,
    to: stretch.to,
  };
}

/** s of the video that shows `distance` m of the route; undefined where it shows the road. */
export const timeAt = (placed: VideoOnRoute, distance: number) =>
  routeVideoTimeAt(placed, distance);
