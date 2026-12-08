// SPDX-License-Identifier: AGPL-3.0-or-later

import { EARTH_RADIUS, type Track } from './route-track.ts';
import { buildVideoTime, type VideoTime, videoTimeAt } from './video-time.ts';

/**
 * A video along a stretch of a route (plans/routen-mit-videos.md, section 4): which second of the
 * video shows which metre of the route. The route is the world and its GPX the distance; the video
 * is a window onto it.
 */

/** A stretch of a route that a video covers, as the route's source lists it. */
export interface VideoStretch {
  /** m of the route where the stretch begins and ends. */
  readonly from: number;
  readonly to: number;
  /** s of the video at the stretch's beginning and end. */
  readonly videoFrom: number;
  readonly videoTo: number;
}

/** A point of a video's track: WGS 84 degrees and the second of the video it was filmed at. */
export interface VideoPoint {
  readonly latitude: number;
  readonly longitude: number;
  /** s of the video. */
  readonly time: number;
}

/** A video on its stretch of a route: the route's distance over the video's time. */
export interface VideoOnRoute {
  readonly stretch: VideoStretch;
  /**
   * How the mapping was found: the video's track projected onto the route, or, where too little
   * of it lay on the route, straight from the stretch's beginning to its end.
   */
  readonly by: 'projection' | 'straight';
  /** The route's distance over the video's time from `offset` s on, smoothed and never falling. */
  readonly table: VideoTime;
  /** s of the video at the table's first entry. */
  readonly offset: number;
}

export const ROUTE_VIDEO = Object.freeze({
  /** m beside the route beyond which a point of the video's track is no point of the route. */
  maxOffRoute: 30,
  /** m before the stretch at which the search for its first point begins. */
  before: 150,
  /** m ahead of the last point found where the next one is looked for. */
  ahead: 400,
  /** m/s more of that window for every second without a point found: up to 108 km/h. */
  reach: 30,
});

/** m east and north of `origin` of a point near it. */
function local(
  origin: { latitude: number; longitude: number },
  point: { latitude: number; longitude: number },
) {
  const radians = Math.PI / 180;
  return {
    x:
      (point.longitude - origin.longitude) *
      radians *
      EARTH_RADIUS *
      Math.cos(origin.latitude * radians),
    y: (point.latitude - origin.latitude) * radians * EARTH_RADIUS,
  };
}

/** The index of the last point of `track` at or before `distance`, 0 before the first. */
function pointAtOrBefore(track: Track, distance: number): number {
  let low = 0;
  let high = track.distances.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((track.distances[middle] ?? 0) <= distance) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * The place on `track` between `from` and `to` m nearest to `point`: its distance along the route
 * and how far beside it the point lies (m).
 */
export function projectOnRoute(
  track: Track,
  point: { latitude: number; longitude: number },
  from: number,
  to: number,
): { readonly distance: number; readonly off: number } | undefined {
  let best: { distance: number; off: number } | undefined;
  const last = track.points.length - 1;
  for (let i = pointAtOrBefore(track, from); i < last && (track.distances[i] ?? 0) <= to; i += 1) {
    const a = track.points[i];
    const b = track.points[i + 1];
    if (!a || !b) break;
    const start = track.distances[i] ?? 0;
    const length = (track.distances[i + 1] ?? start) - start;
    const end = local(a, b);
    const at = local(a, point);
    const squared = end.x * end.x + end.y * end.y;
    const along =
      squared > 0 ? Math.min(1, Math.max(0, (at.x * end.x + at.y * end.y) / squared)) : 0;
    const distance = Math.min(to, Math.max(from, start + along * length));
    const f = length > 0 ? (distance - start) / length : 0;
    const off = Math.hypot(at.x - end.x * f, at.y - end.y * f);
    if (!best || off < best.off) best = { distance, off };
  }
  return best;
}

/** The straight mapping of a stretch: its beginning at its first second, its end at its last. */
function straight(stretch: VideoStretch): VideoOnRoute {
  const seconds = Math.max(0.5, stretch.videoTo - stretch.videoFrom);
  const table = buildVideoTime({
    points: [{ time: 0 }, { time: seconds }],
    distances: [stretch.from, stretch.to],
  });
  return { stretch, by: 'straight', table, offset: stretch.videoFrom };
}

/**
 * The video on its stretch of the route (section 4 of the plan): the points of the video's track
 * between the stretch's first and last second are projected onto the route, each forward of the
 * one before and within a window ahead of it; a point more than 30 m beside the route is left out,
 * and so is one behind the last. The distances over the video's time are then smoothed (σ 4 s, as
 * a video route's, ADR 0062) and never fall. Where fewer than two points lie on the route, the
 * video runs straight from the stretch's beginning to its end.
 */
export function projectVideoOnRoute(
  track: Track,
  video: readonly VideoPoint[],
  stretch: VideoStretch,
): VideoOnRoute {
  const times: number[] = [];
  const distances: number[] = [];
  let last = Math.max(0, stretch.from - ROUTE_VIDEO.before);
  let lastTime: number | undefined;
  for (const point of video) {
    if (point.time < stretch.videoFrom || point.time > stretch.videoTo) continue;
    const waited = lastTime === undefined ? 0 : Math.max(0, point.time - lastTime);
    const to = Math.min(
      track.length,
      stretch.to + ROUTE_VIDEO.before,
      last + ROUTE_VIDEO.ahead + ROUTE_VIDEO.reach * waited,
    );
    const found = projectOnRoute(track, point, last, to);
    if (!found || found.off > ROUTE_VIDEO.maxOffRoute || found.distance < last) continue;
    if (lastTime !== undefined && point.time <= lastTime) continue;
    times.push(point.time);
    distances.push(found.distance);
    last = found.distance;
    lastTime = point.time;
  }
  const first = times[0];
  if (first === undefined || times.length < 2) return straight(stretch);
  const table = buildVideoTime({
    points: times.map((time) => ({ time: time - first })),
    distances,
  });
  // Smoothing keeps the order of a never falling series: this only guards rounding.
  let floor = Number.NEGATIVE_INFINITY;
  const rising = table.distances.map((distance) => (floor = Math.max(floor, distance)));
  return { stretch, by: 'projection', table: { distances: rising }, offset: first };
}

/** The second of the video that shows `distance` m of the route, within the video's stretch. */
export function routeVideoTimeAt(video: VideoOnRoute, distance: number): number {
  const { stretch } = video;
  const time = videoTimeAt(video.table, distance, video.offset);
  return Math.min(stretch.videoTo, Math.max(stretch.videoFrom, time));
}
