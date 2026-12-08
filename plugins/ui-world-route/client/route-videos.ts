// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  plausibleTrack,
  projectOnRoute,
  projectVideoOnRoute,
  routeVideoTimeAt,
  type Track,
  type VideoOnRoute,
  type VideoPiece,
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
  /** [longitude, latitude] where the stretch begins and where the next one does, as the source says. */
  readonly at?: readonly [number, number];
  readonly endAt?: readonly [number, number];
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
  /** m before a video ends, where the road comes next, within which the route world says so. */
  endsWithin: 200,
  /** m of the route either way, at least, within which a stretch's end is looked for at its point. */
  align: 500,
  /** Of the route's distance there, the part either way within which it is looked for, beyond `align`. */
  alignShare: 0.01,
  /** m beside the route beyond which a stretch's point is not on it. */
  alignOff: 50,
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
  const segments = (body.segments as Record<string, unknown>[])
    .filter((segment) => typeof segment?.from_m === 'number')
    .sort((a, b) => (a.from_m as number) - (b.from_m as number));
  return segments.flatMap((segment, i) => {
    const { from_m: from, to_m: to, video, t_from_s: videoFrom, t_to_s: videoTo } = segment;
    if (
      !(typeof from === 'number' &&
      typeof to === 'number' &&
      to > from &&
      typeof video === 'string' &&
      typeof videoFrom === 'number' &&
      typeof videoTo === 'number' &&
      videoTo > videoFrom)
    )
      return [];
    const at = pointOf(segment.at);
    const endAt = pointOf(segments[i + 1]?.at);
    return [{ from, to, videoFrom, videoTo, offer: videoOfferOf(route, video), ...(at ? { at } : {}), ...(endAt ? { endAt } : {}) }];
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
function alignedAt(track: Track, metres: number, point: readonly [number, number] | undefined): number {
  if (!point) return metres;
  const reach = Math.max(ROUTE_VIDEOS.align, metres * ROUTE_VIDEOS.alignShare);
  const found = projectOnRoute(track, { longitude: point[0], latitude: point[1] }, Math.max(0, metres - reach), metres + reach);
  return found && found.off <= ROUTE_VIDEOS.alignOff ? found.distance : metres;
}

/** The stretches with their ends where their points lie on the route's line (ADR 0157). */
export function alignStretches(track: Track, stretches: readonly RouteStretch[]): RouteStretch[] {
  return stretches.flatMap((stretch) => {
    const from = alignedAt(track, stretch.from, stretch.at);
    const to = Math.min(track.length, alignedAt(track, stretch.to, stretch.endAt));
    return to > from ? [{ ...stretch, from, to }] : [];
  });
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

/**
 * A piece of a video on the device, where the route world shows it (ADR 0157): opened and read
 * ahead on its own, so that the next piece of the same video is ready beyond a jump.
 */
export interface VideoWindow {
  /** The same for the same piece of the same video placed anew. */
  readonly key: string;
  readonly placed: PlacedVideo;
  readonly piece: VideoPiece;
}

/** The pieces of the videos on the device in the order of the route. */
export function windowsOf(videos: readonly PlacedVideo[]): VideoWindow[] {
  return videos
    .flatMap((placed) =>
      placed.onRoute.pieces.map((piece, i) => ({ key: `${placed.stretch.offer}@${placed.stretch.from.toFixed(0)}#${i}`, placed, piece })),
    )
    .sort((a, b) => a.piece.from - b.piece.from);
}

/** What the route world shows at a distance: a video at a second of it, or the road. */
export type Shown =
  | { readonly showing: 'video'; readonly window: VideoWindow; readonly time: number }
  | { readonly showing: 'road' };

/** What the route world shows at `distance` m: the piece of a video there, where one is on the device. */
export function shownAt(windows: readonly VideoWindow[], distance: number): Shown {
  const window = windows.find(({ piece }) => distance >= piece.from && distance < piece.to);
  const time = window ? routeVideoTimeAt(window.placed.onRoute, distance) : undefined;
  return window && time !== undefined ? { showing: 'video', window, time } : { showing: 'road' };
}

/** m from `distance` to the next video on the device ahead, within the hint's reach; none beyond it. */
export function nextVideoIn(windows: readonly VideoWindow[], distance: number): number | undefined {
  const next = windows.find(({ piece }) => piece.from > distance);
  const ahead = next ? next.piece.from - distance : undefined;
  return ahead !== undefined && ahead <= ROUTE_VIDEOS.hintWithin ? ahead : undefined;
}

/**
 * m from `distance` to where the video shown there ends and the road comes, within the hint's
 * reach; none where another video follows at once, or far ahead.
 */
export function videoEndsIn(windows: readonly VideoWindow[], distance: number): number | undefined {
  const now = windows.find(({ piece }) => distance >= piece.from && distance < piece.to);
  if (!now) return undefined;
  const ahead = now.piece.to - distance;
  const follows = windows.some(({ piece }) => piece !== now.piece && Math.abs(piece.from - now.piece.to) < 1);
  return !follows && ahead <= ROUTE_VIDEOS.endsWithin ? ahead : undefined;
}

/** The pieces to have open at `distance` m and `speed` m/s: the one there and those soon ahead. */
export function videosToOpen(windows: readonly VideoWindow[], distance: number, speed: number): VideoWindow[] {
  const reach = Math.max(ROUTE_VIDEOS.preloadDistance, Math.max(0, speed) * ROUTE_VIDEOS.preloadSeconds);
  return windows.filter(({ piece }) => piece.to > distance && piece.from <= distance + reach);
}

/** What a ride showed of its route's videos (phase 4 of the plan): logged when it ends. */
export interface VideoMeasures {
  /** m ridden while a video was seen, and while the road was. */
  readonly videoMetres: number;
  readonly roadMetres: number;
  /** m of each spell of the road the route had there, between and beside the videos. */
  readonly gaps: readonly number[];
  /** ms from where a piece of a video begins to its first picture seen. */
  readonly switches: readonly number[];
  /** Pieces ridden into whose picture was never seen. */
  readonly missed: number;
}

/**
 * Measures, frame by frame, what a ride showed: where the route had a video (`wanted`) and
 * whether its picture was seen (`seen`).
 */
export class VideoMeasure {
  private videoMetres = 0;
  private roadMetres = 0;
  private readonly gaps: number[] = [];
  private readonly switches: number[] = [];
  private missed = 0;
  private last: { distance: number; wanted: string | undefined; seen: boolean } | undefined;
  /** Where the spell of road began, and since when (ms) the wanted piece was waited for. */
  private roadFrom: number | undefined;
  private waiting: number | undefined;

  /** One frame: the presented `distance` m at `time` ms, the piece the route has there, if seen. */
  frame(distance: number, time: number, wanted: string | undefined, seen: boolean): void {
    const last = this.last;
    if (last && distance >= last.distance) {
      const moved = distance - last.distance;
      if (last.seen) this.videoMetres += moved;
      else this.roadMetres += moved;
    }
    if (wanted === undefined) this.roadFrom ??= distance;
    else if (this.roadFrom !== undefined) {
      this.closeGap(distance);
    }
    if (wanted !== last?.wanted) {
      if (this.waiting !== undefined) this.missed += 1;
      this.waiting = wanted === undefined || seen ? undefined : time;
      if (wanted !== undefined && seen && last !== undefined) this.switches.push(0);
    } else if (this.waiting !== undefined && seen) {
      this.switches.push(time - this.waiting);
      this.waiting = undefined;
    }
    this.last = { distance, wanted, seen };
  }

  private closeGap(distance: number) {
    const from = this.roadFrom ?? distance;
    if (distance > from) this.gaps.push(distance - from);
    this.roadFrom = undefined;
  }

  /** What was measured; a spell of road or a wait still going counts as it stands. */
  measures(): VideoMeasures {
    const gaps = [...this.gaps];
    const end = this.last?.distance;
    if (this.roadFrom !== undefined && end !== undefined && end > this.roadFrom) gaps.push(end - this.roadFrom);
    return {
      videoMetres: this.videoMetres,
      roadMetres: this.roadMetres,
      gaps,
      switches: [...this.switches],
      missed: this.missed + (this.waiting === undefined ? 0 : 1),
    };
  }
}

/** The measures of a ride as one line for the log; none for a ride that had no video on the route. */
export function describeMeasures(route: string, m: VideoMeasures): string | undefined {
  const ridden = m.videoMetres + m.roadMetres;
  if (ridden <= 0 || (m.switches.length === 0 && m.missed === 0)) return undefined;
  const km = (metres: number) => (metres / 1000).toFixed(1);
  const sorted = [...m.switches].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const gaps = m.gaps.length
    ? `${m.gaps.length} gaps of the road (longest ${km(Math.max(...m.gaps))} km)`
    : 'no gap of the road';
  const switches =
    median === undefined
      ? 'no video seen'
      : `a video seen ${(median / 1000).toFixed(1)} s after its stretch began (median, longest ${((sorted.at(-1) ?? 0) / 1000).toFixed(1)} s)`;
  return `Route "${route}": video on ${Math.round((100 * m.videoMetres) / ridden)} % of ${km(ridden)} km; ${gaps}; ${switches}; ${m.missed} not seen`;
}
