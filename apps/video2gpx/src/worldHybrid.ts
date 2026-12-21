// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Comparison } from "./worldComparison";

export interface HybridRide {
  project: string;
  start: number;
  step: number;
  count: number;
  track: Comparison;
}

export type FusionKey = "fusion" | "fusion-2";
interface FusionSource {
  parts: number;
  read: (part: number) => Promise<ArrayBuffer>;
}

export interface HybridSource extends Partial<Record<FusionKey, FusionSource>> {
  ride: HybridRide;
  read: (part: number) => Promise<ArrayBuffer>;
}

export type WorldStage = "lidar" | "hybrid" | FusionKey;

export function worldStages(source?: HybridSource) {
  const options: [WorldStage, string][] = [["lidar", "LiDAR mit Straße"]];
  if (source) options.push(["hybrid", "Variante A"]);
  if (source?.fusion) options.push(["fusion", "Fusion"]);
  if (source?.["fusion-2"]) options.push(["fusion-2", "Fusion 2"]);
  return options;
}

// The registered stations are monotone. Invert them so a route seek
// streams the same interval as a video seek, even at a cut.
export function timeAtStation({ samples }: Comparison, distance: number) {
  if (!samples.length) return;
  if (!Number.isFinite(distance) || distance < samples[0][1] || distance > samples.at(-1)![1]) return;
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][1] <= distance) lo = mid;
    else hi = mid;
  }
  const [a, x] = samples[lo], [b, y] = samples[hi];
  return distance === y ? b : a + (b - a) * ((distance - x) / (y - x));
}

// Reject the optional preview as a whole if the camera cannot follow it through a cut.
export function hybridManifest(value: unknown, project: string): HybridRide {
  const { project: owner, start, step, count, track } = value as HybridRide;
  const end = start + step * count;
  const rows = (items: number[][], width: number, clock: number, maxGap: number) =>
    items.length > 1 && items[0][0] <= start && items.at(-1)![0] >= end &&
    items.every((r, i) => r.length >= width && r.every(Number.isFinite) && r[clock] === 0 &&
      (!i || (r[0] > items[i-1][0] && r[0] - items[i-1][0] <= maxGap)));
  if (owner !== project || !Number.isInteger(count) || count < 1 || count > 20 ||
      !Number.isFinite(start) || start < 0 || !Number.isFinite(step) || step <= 0 ||
      track.size.length !== 2 || !track.size.every(v => Number.isFinite(v) && v > 0) ||
      track.lens.length !== 4 || !track.lens.every(Number.isFinite) || !(track.lens[0] > 0 && track.lens[1] > 0) ||
      !rows(track.samples.map(([t, s, b]) => [t, s, b]), 3, 2, .32) || track.samples.some((p, i) => i > 0 && p[1] < track.samples[i-1][1]) ||
      track.samples[0][0] !== start || track.samples.at(-1)![0] !== end ||
      !rows(track.poses.map(p => [p.t, p.block, ...p.C, ...p.R.flat()]), 14, 1, .32) ||
      !track.frames || !rows(track.frames, 11, 1, .125) || track.frames.some(f => Math.abs(Math.hypot(...f.slice(5,9))-1) > .001)) {
    throw new Error("Variante A passt nicht zum Projekt oder hat eine unvollständige Kamerabahn.");
  }
  return { project, start, step, count, track };
}

export function hybridPart({ start, step, count }: HybridRide, t: number) {
  if (!Number.isFinite(t) || t < start || t > start + step * count) return;
  return Math.min(count - 1, Math.floor((t - start) / step));
}

export function hybridMesh(bytes: ArrayBuffer) {
  const invalid = "Ungültiges Netz für Variante A.";
  if (bytes.byteLength < 16) throw new Error(invalid);
  const [signature, n, faces] = new Uint32Array(bytes, 0, 4);
  if (signature !== 0x41473256 || n < 3 || n > 600000 || faces < 1 || faces > 1150000 ||
      bytes.byteLength !== 16 + 16 * n + 12 * faces) throw new Error(invalid);
  // Godot reads the entire backing buffer, including bytes outside a typed-array view.
  const positions = new Float32Array(bytes, 16, 3 * n).slice();
  const colors = new Uint8Array(bytes, 16 + 12 * n, 4 * n);
  const indices = new Uint32Array(bytes, 16 + 16 * n).slice();
  for (let i = 0; i < indices.length; i++) if (indices[i] >= n) throw new Error(invalid);
  for (let i = 0; i < positions.length; i++) if (!Number.isFinite(positions[i])) throw new Error(invalid);
  const slopes = new Float32Array(2 * n);
  const surface = new Float32Array(2 * n);
  for (let i = 0; i < n; i++) {
    slopes[2*i] = colors[4*i] / 255;
    slopes[2*i+1] = colors[4*i+1] / 255;
    surface[2*i] = -128;
    surface[2*i+1] = colors[4*i+2] / 255;
  }
  return { positions, indices, slopes, surface };
}

export type HybridMesh = ReturnType<typeof hybridMesh>;

// Keep one adjacent mesh warm. Rapid seeks may finish out of order. Limit active
// transfers and always service the latest position before any prefetch.
export function hybridStream(ride: HybridRide, read: HybridSource["read"],
    display: (mesh?: HybridMesh, part?: number) => void, fail: (reason: string) => void) {
  let wanted: number | undefined, shown: number | undefined, ahead: number | undefined;
  let failed: number | undefined;
  const cache = new Map<number, HybridMesh>();
  const pending = new Set<number>();
  function pump() {
    if (wanted === undefined) return;
    if (shown !== wanted && cache.has(wanted)) {
      shown = wanted;
      display(cache.get(shown), shown);
    }
    const i = shown === wanted ? ahead : wanted;
    if (i === undefined || cache.has(i) || pending.has(i) || pending.size >= 2) return;
    pending.add(i);
    void read(i).then(hybridMesh).then(mesh => {
      if (i === wanted || i === ahead) cache.set(i, mesh);
    }).catch(() => {
      if (wanted === i) { failed = i; fail("Abschnitt " + (i + 1) + " konnte nicht geladen werden."); wanted = undefined; }
      if (ahead === i) ahead = undefined;
    }).finally(() => { pending.delete(i); pump(); });
  }
  function clear() {
    wanted = shown = ahead = failed = undefined;
    cache.clear();
    display();
  }
  function show(t: number) {
    const i = hybridPart(ride, t);
    if (i === undefined) { clear(); return; }
    if (i === failed) return;
    failed = undefined;
    if (i !== wanted && !cache.has(i)) {
      shown = undefined;
      display(undefined, i);
    }
    wanted = i;
    ahead = i + 1 < ride.count && t >= ride.start + ride.step * (i + 1) - 2 ? i + 1 : undefined;
    for (const k of cache.keys()) if (k !== i && k !== ahead) cache.delete(k);
    pump();
  }
  return { show, clear };
}

// Fusion covers the entire ride in one spatial mesh. Parts limit IPC transfers,
// independently of the 15-second intervals of the original reconstruction.
export function fusionParts(ride: HybridRide, value: unknown): number {
  const { project, start, end, parts } = value as { project: string; start: number; end: number; parts: number };
  if (project !== ride.project || start !== ride.start || end !== ride.start + ride.step * ride.count ||
      !Number.isInteger(parts) || parts < 1 || parts > 64) throw new Error("Fusion passt nicht zur Kamerabahn.");
  return parts;
}

// A missing or corrupt revision must not disable the other comparison.
export async function fusionSources(ride: HybridRide, read: (part: number | null, revision: FusionKey) => Promise<ArrayBuffer>) {
  const sources: Partial<Record<FusionKey, FusionSource>> & { error?: string } = {};
  for (const key of ["fusion", "fusion-2"] as const) {
    try {
      const bytes = await read(null, key);
      if (!bytes.byteLength) continue;
      const parts = fusionParts(ride, JSON.parse(new TextDecoder().decode(bytes)));
      sources[key] = { parts, read: part => read(part, key) };
    } catch (e) {
      sources.error = (key === "fusion" ? "Fusion" : "Fusion 2") + " konnte nicht geladen werden. " + String(e);
    }
  }
  return sources;
}

function fusionMesh(bytes: ArrayBuffer): HybridMesh {
  const invalid = "Ungültiges Teilnetz der Fusion.";
  if (bytes.byteLength < 16) throw new Error(invalid);
  const [signature, n, faces] = new Uint32Array(bytes, 0, 4);
  if (signature !== 0x46473256 || n < 3 || n > 245000 || faces < 1 || faces > 420000 ||
      bytes.byteLength !== 16 + 28 * n + 12 * faces) throw new Error(invalid);
  const fields = new Float32Array(bytes, 16, 7 * n);
  const indices = new Uint32Array(bytes, 16 + 28 * n);
  for (let k = 0; k < fields.length; k++) if (!Number.isFinite(fields[k])) throw new Error(invalid);
  for (let k = 0; k < indices.length; k++) if (indices[k] >= n) throw new Error(invalid);
  return { positions: fields.slice(0, 3*n), slopes: fields.slice(3*n, 5*n),
    surface: fields.slice(5*n), indices: indices.slice() };
}

export async function fusionMeshes(parts: number, read: HybridSource["read"], signal?: AbortSignal,
    progress?: (done: number) => void): Promise<HybridMesh[]> {
  const result: HybridMesh[] = [];
  let size = 0;
  for (let i = 0; i < parts; i++) {
    if (signal?.aborted) throw new Error("Ansicht geschlossen.");
    const bytes = await read(i);
    size += bytes.byteLength;
    if (size > 320 * 1024 * 1024) throw new Error("Fusion zu groß für die Vorschau.");
    result.push(fusionMesh(bytes));
    progress?.(i+1);
  }
  return result;
}
