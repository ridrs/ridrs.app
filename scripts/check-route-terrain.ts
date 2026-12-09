// SPDX-License-Identifier: AGPL-3.0-or-later

// Checks a route's terrain file (ADR 0163) as the route world reads it, before a ride on it:
// that the terrain lies under the road's line as burned in, stands above the road in tunnels,
// and gives every piece around the rider its heights. Exits with 1 when a check fails.
//
//   pnpm check:route-terrain <route folder> | <route.gpx> <terrain.pmtiles>
//
// A route folder holds `route.gpx` and `terrain.pmtiles`, as the media folder keeps them.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildTrack, parseRouteLine } from '@ridrs/ride';
import { bytesSource, lineOf, loadAround, selectPieces, Terrain, TerrainPieces } from '@ridrs/road-view';

/** What the terrain should do along the road (ADR 0163, decision 2). */
const TARGET = {
  /** m the terrain lies under the road's line. */
  under: 0.1,
  /** m within which 95 % of the places on the road meet `under`. */
  p95: 0.1,
  /** m within which every place on the road meets `under`. */
  max: 0.5,
  /** m between the places checked on the road. */
  every: 250,
  /** m around a tunnel or bridge left out: the road leaves the terrain there. */
  structurePad: 30,
  /** Places along the route where the pieces around the rider are built. */
  eyes: 12,
};

const args = process.argv.slice(2);
const [gpxPath, terrainPath] =
  args.length === 1 && args[0]
    ? [join(args[0], 'route.gpx'), join(args[0], 'terrain.pmtiles')]
    : (args as [string, string]);
if (!gpxPath || !terrainPath) {
  console.error('Usage: pnpm check:route-terrain <route folder> | <route.gpx> <terrain.pmtiles>');
  process.exit(2);
}

const track = buildTrack(parseRouteLine(await readFile(gpxPath, 'utf8')).points);
const line = lineOf(track);
const bytes = new Uint8Array(await readFile(terrainPath));
const terrain = await Terrain.open(bytesSource(bytes, 'terrain.pmtiles'));
const { tunnels, bridges } = terrain.structures;
const failures: string[] = [];

console.log(`${(track.length / 1000).toFixed(1)} km, ${(bytes.length / 1e6).toFixed(1)} MB`);
console.log(`zooms ${terrain.zooms.join(', ')}; ${tunnels.length} tunnels, ${bridges.length} bridges`);
for (const credit of terrain.credits) console.log(`  ${credit}`);
if (terrain.credits.length === 0) failures.push('the file names no source to credit');

const near = (d: number, stretches: readonly (readonly [number, number])[]) =>
  stretches.some(([from, to]) => d >= from - TARGET.structurePad && d <= to + TARGET.structurePad);

// The road burned in: the terrain under the line wherever the road lies on it.
const off: number[] = [];
let missing = 0;
let left = 0;
for (let d = 0; d <= track.length; d += TARGET.every) {
  if (near(d, tunnels) || near(d, bridges)) {
    left += 1;
    continue;
  }
  const road = line.at(d);
  await loadAround(terrain, road);
  const height = terrain.heightAt(road.latitude, road.longitude);
  if (height === undefined) {
    missing += 1;
    failures.push(`no terrain at ${(d / 1000).toFixed(2)} km`);
    continue;
  }
  const error = Math.abs(height - (road.elevation - TARGET.under));
  off.push(error);
  if (error > TARGET.max) {
    failures.push(`at ${(d / 1000).toFixed(2)} km the terrain lies ${(height - road.elevation).toFixed(2)} m from the road`);
  }
}
off.sort((a, b) => a - b);
const quantile = (p: number) => off[Math.min(off.length - 1, Math.floor(p * off.length))] ?? Number.NaN;
console.log(
  `road: ${off.length} places, ${left} at tunnels or bridges, ${missing} without terrain; off by median ${quantile(0.5).toFixed(3)} m, p95 ${quantile(0.95).toFixed(3)} m, max ${quantile(1).toFixed(3)} m`,
);
if (quantile(0.95) > TARGET.p95) failures.push(`p95 ${quantile(0.95).toFixed(3)} m > ${TARGET.p95} m`);

// Tunnels: longer than their portals, the mountain stands above the road at their middle.
let low = 0;
for (const [from, to] of tunnels) {
  if (to - from <= 60) continue;
  const middle = line.at((from + to) / 2);
  await loadAround(terrain, middle);
  const height = terrain.heightAt(middle.latitude, middle.longitude) ?? Number.NEGATIVE_INFINITY;
  if (height <= middle.elevation + 1) low += 1;
}
console.log(`tunnels: ${low} longer than 60 m with no terrain above their middle`);

// The pieces around the rider: each has its heights once the tiles are loaded.
const timings: number[] = [];
let most = 0;
for (let i = 0; i <= TARGET.eyes; i += 1) {
  const d = (track.length * i) / TARGET.eyes;
  const eye = line.at(d);
  await loadAround(terrain, eye);
  const start = performance.now();
  const { meshes } = new TerrainPieces(terrain).at(eye);
  timings.push(performance.now() - start);
  most = Math.max(most, meshes.length);
  const wanted = selectPieces(terrain, eye).length;
  if (meshes.length !== wanted) {
    failures.push(`at ${(d / 1000).toFixed(1)} km only ${meshes.length} of ${wanted} pieces have heights`);
  }
}
console.log(
  `pieces: up to ${most} around the rider, all built anew in ${Math.min(...timings).toFixed(0)}–${Math.max(...timings).toFixed(0)} ms (the view builds a few a frame)`,
);

if (failures.length > 0) {
  console.error(failures.map((failure) => `✗ ${failure}`).join('\n'));
  process.exit(1);
}
console.log('✓ the terrain fits the road');
