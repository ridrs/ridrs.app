// SPDX-License-Identifier: AGPL-3.0-or-later
export interface Measurement {
  t: number;
  C: number[];
  R: number[][];
  // A continuous playback section. Older previews use the original COLMAP block.
  block: number;
  kind?: "measured" | "visual" | "blend" | "route";
}

export interface Comparison {
  samples: [time: number, distance: number, shot: number, height?: number, pitch?: number][];
  poses: Measurement[];
  size: [number, number];
  lens: [fx: number, fy: number, cx: number, cy: number];
  height: number;
  original?: string;
}

function bracket<T>(items: T[], t: number, time: (item: T) => number) {
  let lo = 0, hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (time(items[mid]) < t) lo = mid + 1; else hi = mid;
  }
  const b = items[lo];
  if (!b) return null;
  if (time(b) === t) return { a: b, b, u: 0 };
  if (!lo) return null;
  const a = items[lo - 1];
  return { a, b, u: (t - time(a)) / (time(b) - time(a)) };
}

function shotAt(track: Comparison, t: number) {
  const seg = bracket(track.samples, t, s => s[0]);
  if (!seg || seg.a[2] !== seg.b[2]) return null;
  return seg;
}

function connected(a: Measurement, b: Measurement) {
  return a.block === b.block && b.t - a.t <= .32;
}

// Independent pairs for Godot. Keep the registered height even where the
// selected road or terrain disagrees with the reconstructed camera.
export function cameraPath(track: Comparison, estimated = false) {
  const vertices: number[] = [];
  let previousShot: number | undefined;
  for (const [i, pose] of track.poses.entries()) {
    const shot = shotAt(track, pose.t)?.a[2];
    const previous = track.poses[i - 1];
    if (previous && shot !== undefined && shot === previousShot && connected(previous, pose)
      && (intervalKind(previous, pose) !== "measured") === estimated) {
      vertices.push(...previous.C, ...pose.C);
    }
    previousShot = shot;
  }
  return new Float32Array(vertices);
}

function intervalKind(a: Measurement, b: Measurement) {
  const first = a.kind ?? "measured";
  return first === (b.kind ?? "measured") ? first : "blend";
}

// The same video clock drives all stages. Never bridge missing playback
// samples or mix poses from different sections in the viewer.
export function atTime(track: Comparison, t: number) {
  const seg = shotAt(track, t);
  if (!seg) return null;
  const distance = seg.a[1] + (seg.b[1] - seg.a[1]) * seg.u;
  const height = seg.a[3] != null && seg.b[3] != null ? seg.a[3] + (seg.b[3] - seg.a[3]) * seg.u : undefined;
  const pitch = seg.a[4] != null && seg.b[4] != null ? seg.a[4] + (seg.b[4] - seg.a[4]) * seg.u : undefined;
  const pair = bracket(track.poses, t, p => p.t);
  if (!pair || !connected(pair.a, pair.b)) return { distance, height, pitch };
  const { a, b, u } = pair;
  const mix = (x: number[], y: number[]) => x.map((v, i) => v + (y[i] - v) * u);
  return { distance, height, kind: intervalKind(a, b), C: mix(a.C, b.C), R: a.R.map((axis, i) => mix(axis, b.R[i])) };
}

export interface VideoSource {
  track: Comparison;
  url: (path?: string) => Promise<string>;
}

export function videoClock(seconds: number) {
  const ticks = Math.round(seconds * 100);
  const two = (n: number) => String(n).padStart(2, "0");
  return two(Math.floor(ticks / 6000)) + ":" + two(Math.floor(ticks / 100) % 60) + "," + two(ticks % 100);
}
