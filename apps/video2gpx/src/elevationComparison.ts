// SPDX-License-Identifier: AGPL-3.0-or-later

import { gradeSeries } from "./elevationStats";
import type { ParsedHint } from "./hint";
import type { ElevationProfile, RoutePoint } from "./types";

type Point = Pick<RoutePoint, "lat" | "lon" | "arc_m" | "extrapolated">;
type LocatedPoint = Point & { arc_m: number };
type Profile = Pick<ElevationProfile, "s0" | "ds" | "z" | "sections">;
interface Sample { lat: number; lon: number; z: number; s: number }
interface Series { z: number[]; grade: number[] }
export interface ElevationSeries extends Profile {
  grade: number[];
  reference: Series | null;
}

const METRES = 111320;
const MAX_OFFSET = 50;
const WINDOW = 50;

// Search short blocks of the GPX, rejecting distant blocks before projecting on individual edges.
function indexRuns(heights: ParsedHint["heights"]) {
  const blocks = [];
  for (const run of heights) {
    const line: Sample[] = [];
    for (const [lat, lon, z] of run) {
      const a = line.at(-1);
      const ds = a ? METRES * Math.hypot(lat - a.lat, (lon - a.lon) * Math.cos((lat + a.lat) * Math.PI / 360)) : 0;
      if (a && !ds) continue;
      line.push({ lat, lon, z, s: (a?.s ?? 0) + ds });
    }
    for (let start = 0; start < line.length - 1; start += 32) {
      const end = Math.min(start + 32, line.length - 1);
      const part = line.slice(start, end + 1), lat = part.map((p) => p.lat), lon = part.map((p) => p.lon);
      blocks.push({ line, start, end, south: Math.min(...lat), north: Math.max(...lat), west: Math.min(...lon), east: Math.max(...lon) });
    }
  }
  return blocks;
}

function heightAt(line: Sample[], s: number) {
  let lo = 0, hi = line.length - 1;
  while (hi > lo + 1) {
    const mid = (lo + hi) >> 1;
    if (line[mid].s <= s) lo = mid; else hi = mid;
  }
  const a = line[lo], b = line[hi];
  return a.z + (b.z - a.z) * (s - a.s) / (b.s - a.s);
}

/** Match by location, not by elapsed distance. The ride may start halfway along the hint or travel backwards.
 * Measure the grade along the GPX itself, so small lateral offsets and shortcuts cannot manufacture a climb. */
function align(grid: Profile, points: LocatedPoint[], heights: ParsedHint["heights"]): Series | null {
  const blocks = indexRuns(heights);
  const z = new Array<number>(grid.z.length).fill(NaN), grade = z.slice();
  let j = 1, previous: Sample[] | undefined, previousS = 0;
  for (let i = 0; i < z.length; i++) {
    const arc = grid.s0 + i * grid.ds;
    while (j < points.length && points[j].arc_m < arc) j++;
    if (j >= points.length) break;
    const a = points[j - 1], b = points[j];
    if (arc < a.arc_m || b.arc_m <= a.arc_m) { previous = undefined; continue; }
    const f = (arc - a.arc_m) / (b.arc_m - a.arc_m);
    const lat = a.lat + f * (b.lat - a.lat), lon = a.lon + f * (b.lon - a.lon);
    const k = Math.cos(lat * Math.PI / 180), margin = MAX_OFFSET / METRES;
    let best = margin ** 2, match: Sample[] | undefined, s = 0, direction = 1;
    for (const block of blocks) {
      if (lat < block.south - margin || lat > block.north + margin || lon < block.west - margin / k || lon > block.east + margin / k) continue;
      const line = block.line;
      for (let m = block.start; m < block.end; m++) {
        const u = line[m], v = line[m + 1];
        const dx = (v.lon - u.lon) * k, dy = v.lat - u.lat, x = (lon - u.lon) * k, y = lat - u.lat;
        const t = (x * dx + y * dy) / (dx * dx + dy * dy);
        const h = Math.max(0, Math.min(1, t)), d2 = (x - h * dx) ** 2 + (y - h * dy) ** 2;
        if (d2 >= best) continue;
        // The closest endpoint still wins inside a gap. Rejecting that edge earlier would
        // let a more distant interior vertex extend the run into the missing heights.
        best = d2;
        const outside = (t < -1e-8 && m === 0) || (t > 1 + 1e-8 && m + 2 === line.length);
        match = outside ? undefined : line;
        s = u.s + h * (v.s - u.s);
        direction = (b.lon - a.lon) * k * dx + (b.lat - a.lat) * dy < 0 ? -1 : 1;
      }
    }
    // Leave a break between segments and where a shortcut jumps to another part of the GPX.
    if (match && (!previous || (match === previous && Math.abs(s - previousS) <= MAX_OFFSET + grid.ds))) {
      const left = Math.max(0, s - WINDOW / 2), right = Math.min(match[match.length - 1].s, s + WINDOW / 2);
      z[i] = heightAt(match, s);
      grade[i] = direction * 100 * (heightAt(match, right) - heightAt(match, left)) / (right - left);
    }
    previous = match; previousS = s;
  }
  return z.some(Number.isFinite) ? { z, grade } : null;
}

/** The reference is display-only. Without DEM tiles it still has a distance axis from the result. */
export function elevationSeries(profile: Profile | null, route: Point[], hint: ParsedHint | null): ElevationSeries | null {
  const points = hint?.heights.length ? route.filter((p): p is LocatedPoint => !p.extrapolated && Number.isFinite(p.arc_m)) : [];
  let grid = profile;
  if (!grid && points.length > 1) {
    const s0 = points[0].arc_m, length = points[points.length - 1].arc_m - s0;
    if (length > 0) {
      const n = Math.ceil(length / 5);
      grid = { s0, ds: length / n, z: new Array<number>(n + 1).fill(NaN) };
    }
  }
  if (!grid || grid.z.length < 2) return null;
  const reference = hint && points.length > 1 ? align(grid, points, hint.heights) : null;
  if (!profile && !reference) return null;
  return { ...grid, grade: gradeSeries(grid.z, grid.ds, WINDOW), reference };
}
