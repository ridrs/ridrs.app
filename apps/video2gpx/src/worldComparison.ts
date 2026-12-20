// SPDX-License-Identifier: AGPL-3.0-or-later
export interface Measurement {
  t: number;
  C: number[];
  R: number[][];
  // A continuous playback section. Older previews use the original COLMAP block.
  block: number;
  distance?: number;
  kind?: "measured" | "visual" | "blend" | "route";
}

export interface Comparison {
  samples: [time: number, distance: number, shot: number, height?: number, pitch?: number][];
  poses: Measurement[];
  size: [number, number];
  lens: [fx: number, fy: number, cx: number, cy: number];
  height: number;
  original?: string;
  // Absolute source PTS, shot block, centre in metres, world-to-camera quaternion (xyzw),
  // held-out p90 error in pixels. Negative values denote anchors or interpolation. Final flag marks weak anchoring.
  frames?: number[][];
  frameSummary?: {
    frames: number;
    unmatched: number;
    interpolated: number;
    controlPoints: number;
    baselineWithinPixel: number;
    withinPixel: number;
  };
  automatic?: { method?: "flow"; frames: number; accepted: number };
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

// Only indexed, forward running paths can also drive the distance slider.
export function atDistance(track: Comparison, distance: number) {
  if (track.poses[0]?.distance == null) return null;
  const pair = bracket(track.poses, distance, p => p.distance!);
  if (!pair || !connected(pair.a, pair.b)) return null;
  const { a, b, u } = pair;
  const shot = shotAt(track, a.t);
  if (!shot || shot.a[2] !== shotAt(track, b.t)?.a[2]) return null;
  const mix = (i: number) => a.C[i] + u * (b.C[i] - a.C[i]);
  return { x: mix(0), z: mix(2) };
}

// Independent pairs for Godot. Keep the registered height even where the
// selected road or terrain disagrees with the reconstructed camera.
export function cameraPath(track: Comparison, transition = false) {
  const vertices: number[] = [];
  let previousShot: number | undefined;
  for (const [i, pose] of track.poses.entries()) {
    const shot = shotAt(track, pose.t)?.a[2];
    const previous = track.poses[i - 1];
    const kind = previous && intervalKind(previous, pose);
    if (previous && shot !== undefined && shot === previousShot && connected(previous, pose)
      && (kind === "blend" || kind === "route") === transition) {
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

type VideoPose = {
  distance: number;
  height?: number;
  pitch?: number;
  kind?: Measurement["kind"] | "tracked" | "local";
  C?: number[];
  R?: number[][];
};

function framePose(track: Comparison, t: number, block: number): Pick<VideoPose, "kind" | "C" | "R"> | undefined {
  if (!track.frames?.length) return;
  const pair = bracket(track.frames, t, p => p[0]);
  if (!pair) return;
  const { a, b, u } = pair;
  if (a[1] !== block || b[1] !== block || b[0] - a[0] > .125) return;
  const mix = (i: number) => a[i] + u * (b[i] - a[i]);
  // Take the short path even when neighbouring quaternion signs differ.
  const sign = a[5]*b[5] + a[6]*b[6] + a[7]*b[7] + a[8]*b[8] < 0 ? -1 : 1;
  const q = [5, 6, 7, 8].map(i => (1 - u)*a[i] + u*sign*b[i]);
  const norm = Math.hypot(...q);
  if (!norm) return;
  const [x, y, z, w] = q.map(v => v / norm);
  const R = [
    [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
    [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
    [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)],
  ];
  const kind = a[9] === -2 || b[9] === -2 ? "blend" : a[9] < 0 && b[9] < 0 ? "visual"
    : a[10] || b[10] ? "local" : "tracked";
  return { kind, C: [mix(2), mix(3), mix(4)], R };
}

// The same video clock drives all stages. Never bridge missing playback
// samples or mix poses from different sections in the viewer.
export function atTime(track: Comparison, t: number): VideoPose | null {
  const seg = shotAt(track, t);
  if (!seg) return null;
  const distance = seg.a[1] + (seg.b[1] - seg.a[1]) * seg.u;
  const height = seg.a[3] != null && seg.b[3] != null ? seg.a[3] + (seg.b[3] - seg.a[3]) * seg.u : undefined;
  const pitch = seg.a[4] != null && seg.b[4] != null ? seg.a[4] + (seg.b[4] - seg.a[4]) * seg.u : undefined;
  const pair = bracket(track.poses, t, p => p.t);
  // Anchor timestamps can differ from their source frames by up to 6 ms.
  // Beyond that tolerance only a checked local tail may extend the shot.
  if (!pair && track.poses.length && track.frames?.length) {
    const before = t < track.poses[0].t;
    const edge = before ? track.poses[0] : track.poses.at(-1)!;
    const delta = Math.abs(t - edge.t);
    if (delta <= .51 && shotAt(track, edge.t)?.a[2] === seg.a[2]) {
      const frame = framePose(track, t, edge.block);
      if (frame && (delta <= .006 || (!before && frame.kind === "local"))) {
        return { distance, height, ...frame };
      }
    }
  }
  if (!pair || !connected(pair.a, pair.b) || shotAt(track, pair.a.t)?.a[2] !== seg.a[2]
    || shotAt(track, pair.b.t)?.a[2] !== seg.a[2]) return { distance, height, pitch };
  const { a, b, u } = pair;
  const refined = framePose(track, t, a.block);
  if (refined) return { distance, height, ...refined };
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

export function cameraLabel(track: Comparison) {
  const { poses, automatic } = track;
  if (!poses.length) return "Fahrlinie aus Route geschätzt";
  const origin = automatic
    ? `${automatic.method === "flow" ? "Bildspuren" : "F5 automatisch"} · ${Math.round(100 * automatic.accepted / automatic.frames)} % der Abtastpunkte (4 Hz)`
    : "Fahrlinie importiert";
  const support = automatic ? ` · ${poses.filter(p => p.kind === "visual").length.toLocaleString("de-DE")} direkt bildgestützt` : "";
  const checked = track.frames?.filter(row => row[9] >= 0).length ?? 0;
  const local = track.frames?.filter(row => row[10]).length ?? 0;
  const frameLabel = track.frames ? ` · ${checked.toLocaleString("de-DE")} Einzelbild${checked === 1 ? "" : "er"} nachgeführt${local ? `, davon ${local.toLocaleString("de-DE")} nur lokal` : ""}` : "";
  return `${origin} · ${videoClock(poses[0].t)}–${videoClock(poses.at(-1)!.t)} · ${poses.length.toLocaleString("de-DE")} Kameraposen${support}${frameLabel}`;
}
