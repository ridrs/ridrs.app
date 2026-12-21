// SPDX-License-Identifier: AGPL-3.0-or-later
import { placeAt, type Track } from './route-track.ts';
import {
  pieceOf,
  projectOnRoute,
  type VideoOnRoute,
  type VideoPiece,
  type VideoStretch,
} from './route-video.ts';

export interface CameraPiece {
  from_m: number;
  to_m: number;
  kind: 'video';
  anchors: [number, number][];
}
export interface RoadGap {
  from_m: number;
  to_m: number;
  kind: 'road';
  reason: 'cut' | 'slow';
}
export interface Playback {
  format: 'ridrs-video-playback';
  version: 1;
  video_id: string;
  length_m: number;
  segments: (CameraPiece | RoadGap)[];
}
export function readPlayback(text: string, id: string, length: number): Playback {
  const p = JSON.parse(text) as Playback;
  const fail = (): never => {
    throw new Error('Invalid Scenic road or movie clock');
  };
  if (
    p.version !== 1 ||
    p.format !== 'ridrs-video-playback' ||
    p.video_id !== id ||
    !Number.isFinite(p.length_m) ||
    Math.abs(p.length_m - length) > 0.001
  )
    fail();
  let end = 0,
    time = -1;
  for (const part of p.segments) {
    if (part.from_m !== end || !Number.isFinite(part.to_m) || part.to_m <= end) fail();
    if (part.kind === 'video') {
      if (
        part.anchors.length < 2 ||
        part.anchors[0]?.[0] !== end ||
        part.anchors.at(-1)?.[0] !== part.to_m
      )
        fail();
      let last = -1;
      for (const [m, t] of part.anchors) {
        if (!Number.isFinite(m) || !Number.isFinite(t) || t < 0 || m <= last || t <= time) fail();
        time = t;
        last = m;
      }
    } else if (part.kind !== 'road' || 'anchors' in part || !['cut', 'slow'].includes(part.reason))
      fail();
    end = part.to_m;
  }
  if (end !== p.length_m || time < 0) fail();
  return p;
}

export function skippableGaps(clock: Playback, minimum = 300): [number, number][] {
  return clock.segments.flatMap((part, i) =>
    part.kind === 'road' &&
    part.to_m - part.from_m >= minimum &&
    clock.segments[i + 1]?.kind === 'video'
      ? [[part.from_m, part.to_m] as [number, number]]
      : [],
  );
}

// For its own GPX the distances are already exact. For an edited route, project only
// measured anchors within this clip. Never extrapolate a clip into an explicit gap.
export function continuousVideo(
  clock: Playback,
  stretch: VideoStretch,
  projection?: { road: Track; route: Track },
): VideoOnRoute {
  const pieces: VideoPiece[] = [];
  let cursor = stretch.from;
  let previousMetre = 0;
  for (const part of clock.segments) {
    if (part.kind !== 'video') continue;
    const times: number[] = [],
      distances: number[] = [];
    for (const [m, t] of part.anchors) {
      if (t < stretch.videoFrom || t > stretch.videoTo) continue;
      let d = m;
      if (projection) {
        const on = projectOnRoute(
          projection.route,
          placeAt(projection.road, m),
          cursor,
          Math.min(stretch.to, cursor + Math.max(100, m - previousMetre + 100)),
        );
        if (!on || on.off > 30) continue;
        d = on.distance;
      }
      if (d < cursor || d > stretch.to) continue;
      cursor = d;
      previousMetre = m;
      distances.push(d);
      times.push(t);
    }
    const first = distances[0],
      last = distances.at(-1);
    if (first !== undefined && last !== undefined && last > first) {
      const piece = pieceOf(times, distances, first, last);
      // Keep the exact shot edges even if smoothing moves the end samples.
      const ds = piece.table.distances.map((x) => Math.max(first, Math.min(last, x)));
      ds[0] = first;
      if (ds.length > 1) ds[ds.length - 1] = last;
      pieces.push({ ...piece, table: { distances: ds } });
    }
  }
  return { stretch, by: 'projection', pieces };
}
