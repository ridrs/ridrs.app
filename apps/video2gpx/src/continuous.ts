// SPDX-License-Identifier: AGPL-3.0-or-later
import type { AtlasJob, AtlasPayload } from "./atlas";
import type { RoutePoint } from "./types";

export type RoadPoint = [number, number, number, number]; // metres, lon, lat, elevation
export interface Transition {
  reason: string; from_m: number; to_m: number; t0: number; t1: number;
  shot_s?: number; model_s?: number; omit?: boolean; source?: string; position_change?: boolean;
}
type Piece = { from_m: number; to_m: number } & (
  { kind: "video"; anchors: [number, number][] } | { kind: "road"; reason: string });
export interface Review {
  revision: string; line: RoadPoint[]; events: Transition[]; uncertain_samples: number;
  playback: { length_m: number; segments: Piece[] };
}
export interface RoadRequest {
  video_id: string; result: string; start: number; end: number; duration: number;
  slow: number[]; approved?: string; payload?: AtlasPayload;
}

export function reviewKey(q: RoadRequest, heightRevision: string) {
  return JSON.stringify([q.video_id, q.result, q.start, q.end, q.duration, q.slow, heightRevision]);
}

/** A local project can have an arbitrary title. Only bind it when there is a source identifier. */
export function checkJob(job: AtlasJob, video: string, duration: number, points: RoutePoint[], source?: string | null) {
  const name = video.split(/[\\/]/).at(-1) ?? "";
  const id = job.video_id;
  const url = new URL(job.url);
  const remote = url.searchParams.get("v") ?? (url.hostname === "youtu.be" ? url.pathname.slice(1) : null);
  const local = source?.match(/(?:[?&]v=|youtu\.be\/)([\w-]{11})(?:[?&#/]|$)/)?.[1];
  if ((remote && remote !== id) || (local && local !== id) ||
      (!local && !new RegExp(`(?:^|[^a-zA-Z0-9])${id}(?:$|[^a-zA-Z0-9])`).test(name)))
    throw new Error("Video-ID passt nicht. Bei umbenannten Dateien die Quelle im Incyclist-Export prüfen.");
  if (!(duration > 0) || (job.duration_s != null && Math.abs(duration - job.duration_s) > 2) ||
      points.some(p => p.t < 0 || p.t > duration + 1))
    throw new Error("Laufzeit oder Zeitbasis weicht vom Scenic-Auftrag ab.");
  const b = job.bbox;
  if (b && points.some(p => !p.extrapolated && (p.lat < b.south || p.lat > b.north || p.lon < b.west || p.lon > b.east)))
    throw new Error("Die Fahrt liegt teilweise außerhalb des Suchrahmens des Auftrags.");
}

/** Piece boundaries are half-open. Never interpolate between two pieces. */
export function frameAt(pieces: Piece[], m: number): number | undefined {
  const piece = pieces.find(p => p.from_m <= m && m < p.to_m);
  if (!piece || piece.kind === "road") return;
  const points = piece.anchors;
  let lo = 0, hi = points.length - 1;
  while (hi > lo + 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] > m) hi = mid;
    else lo = mid;
  }
  const [a, t] = points[lo], [b, u] = points[hi];
  return t + (u - t) * (m - a) / (b - a);
}
