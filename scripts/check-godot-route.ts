// SPDX-License-Identifier: AGPL-3.0-or-later

// Holds Godot's route scene (apps/godot-route, ADR 0166) to @ridrs/road-view: Godot builds the
// road from the route's files in GDScript, the road view's TypeScript stays the reference the
// scenarios check. Runs the scene headless in its check mode and compares the smoothed line, the
// camera, the plain, the road's cross sections and vertices, the terrain's heights and the world's
// buildings and trees (ADR 0168) at places along the route. Exits with 1 when a value differs.
//
//   pnpm check:godot-route [<route folder> | <route.gpx> [<terrain.pmtiles> [<world.pmtiles>]]]
//
// Without arguments the test route's terrain and world (tests/fixtures/terrain). Godot is RIDRS_GODOT, else
// tools/godot/Godot.app beside the checkout or beside its worktrees' folder.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTrack, parseRouteLine } from '@ridrs/ride';
import {
  bytesSource,
  cameraAt,
  groundOf,
  lineOf,
  lensWith,
  NO_STRUCTURES,
  type Origin,
  plainAt,
  poseWith,
  roadMesh,
  sections,
  Terrain,
  tileXY,
  World,
} from '@ridrs/road-view';

/** How near Godot's values must come to the road view's. */
const TOLERANCE = {
  /** Degrees of the line: some 0.1 mm. */
  degrees: 1e-9,
  /** m of heights and of places in the frame (Godot's vectors are 32-bit floats). */
  metres: 5e-3,
  /** Of unit vectors (32-bit floats). */
  unit: 1e-5,
};
/** A video's lens, a little off in every way, for Godot's capture mode (ADR 0165). */
const CHECK_LENS = lensWith({ fovY: 0.8, height: 1.3, side: 1.6, yaw: 0.03, pitch: -0.05, roll: 0.02 });
/** m of road Godot and the road view build from each place. */
const ROAD = 200;
/** Places checked along the route. */
const PLACES = 9;

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const fixture = join(repository, 'tests/fixtures/terrain');
const [gpx, terrainFile, worldFile] =
  args.length === 0
    ? [join(fixture, 'route.gpx'), join(fixture, 'terrain.pmtiles'), join(fixture, 'world.pmtiles')]
    : args.length === 1 && !args[0]?.endsWith('.gpx')
      ? ['route.gpx', 'terrain.pmtiles', 'world.pmtiles'].map((name) => join(args[0] as string, name))
      : [args[0] as string, args[1], args[2]];
const terrainPath = terrainFile && existsSync(terrainFile) ? resolve(terrainFile) : undefined;
const worldPath = terrainPath && worldFile && existsSync(worldFile) ? resolve(worldFile) : undefined;
/** m around each place the world is compared within. */
const WORLD_AROUND = 400;
const WORLD_PLACES = 8;

const godot =
  process.env.RIDRS_GODOT ??
  ['..', '../..']
    .map((up) => join(repository, up, 'tools/godot/Godot.app/Contents/MacOS/Godot'))
    .find((path) => existsSync(path));
if (!godot) {
  console.error('Godot is not here: set RIDRS_GODOT to its binary (an editor build of Godot 4.7).');
  process.exit(2);
}

const track = buildTrack(parseRouteLine(await readFile(gpx as string, 'utf8')).points);
const line = lineOf(track);
const terrain = terrainPath
  ? await Terrain.open(bytesSource(new Uint8Array(await readFile(terrainPath)), 'terrain.pmtiles'))
  : undefined;
const structures = terrain?.structures ?? NO_STRUCTURES;
const world = worldPath
  ? await World.open(bytesSource(new Uint8Array(await readFile(worldPath)), 'world.pmtiles'))
  : undefined;

// Places along the route, off the metre grid too, and each tunnel's and bridge's middle.
const distances = Array.from({ length: PLACES }, (_, i) => (track.length * i) / PLACES + (i % 2) * 0.37);
for (const [from, to] of [...structures.tunnels, ...structures.bridges]) distances.push((from + to) / 2 - ROAD / 2);
// The world's places: every 500 m where it has buildings or trees, at most WORLD_PLACES of them.
if (world) {
  const found: number[] = [];
  for (let d = 0; d < track.length && found.length < WORLD_PLACES; d += 500) {
    const part = await world.around(line.at(d), WORLD_AROUND);
    if (part.buildings.length + part.trees.length > 0) found.push(d + 0.21);
  }
  distances.push(...found);
}

const folder = await mkdtemp(join(tmpdir(), 'ridrs-godot-check-'));
const out = join(folder, 'check.json');
// The project as the app starts it: without Godot's import cache (`.godot/`), which only a checkout
// where Godot ran has.
const project = join(folder, 'godot-route');
try {
  await cp(join(repository, 'apps/godot-route'), project, {
    recursive: true,
    filter: (source) => !source.split(/[\\/]/).includes('.godot'),
  });
  execFileSync(
    godot,
    [
      '--headless',
      '--quit-after',
      '600',
      '--path',
      project,
      '--',
      `--route=${resolve(gpx as string)}`,
      ...(terrainPath ? [`--terrain=${terrainPath}`] : []),
      ...(worldPath ? [`--world=${worldPath}`] : []),
      `--check=${out}`,
      `--distances=${distances.join(',')}`,
      `--lens=${JSON.stringify(CHECK_LENS)}`,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  if (!existsSync(out)) {
    console.error('Godot wrote no check: its scripts did not run (see its errors above).');
    process.exit(1);
  }
  const godotSays = JSON.parse(await readFile(out, 'utf8')) as {
    length: number;
    points: number;
    at: {
      distance: number;
      line: [number, number, number];
      eye: [number, number, number];
      target: [number, number, number];
      plain: number;
      sections: number;
      vertices: number;
      height?: number;
      /** [id, height, roof, corners, ground]; [id, latitude, longitude, height, crown, ground]. */
      world?: { buildings: [number, number, string, number, number | null][]; trees: number[][] };
      lens: { eye: [number, number, number]; forward: [number, number, number]; up: [number, number, number] };
    }[];
    tunnels?: [number, number][];
    bridges?: [number, number][];
  };
  const failures: string[] = [];
  const near = (what: string, godotValue: number, reference: number, tolerance: number) => {
    if (!(Math.abs(godotValue - reference) <= tolerance)) {
      failures.push(`${what}: Godot ${godotValue}, road view ${reference}`);
    }
  };
  near('route length', godotSays.length, track.length, TOLERANCE.metres);
  if (godotSays.points !== track.points.length) {
    failures.push(`track points: Godot ${godotSays.points}, road view ${track.points.length}`);
  }
  for (const at of godotSays.at) {
    const d = at.distance;
    const place = line.at(d);
    // In the frame of the place itself, as the road is built around the rider.
    const origin: Origin = { latitude: place.latitude, longitude: place.longitude, elevation: place.elevation };
    near(`line at ${d} m, latitude`, at.line[0], place.latitude, TOLERANCE.degrees);
    near(`line at ${d} m, longitude`, at.line[1], place.longitude, TOLERANCE.degrees);
    near(`line at ${d} m, elevation`, at.line[2], place.elevation, TOLERANCE.metres);
    const camera = cameraAt(track, origin, d);
    for (const k of [0, 1, 2] as const) {
      near(`eye at ${d} m [${k}]`, at.eye[k], camera.eye[k], TOLERANCE.metres);
      near(`target at ${d} m [${k}]`, at.target[k], camera.target[k], TOLERANCE.metres);
    }
    // A video's lens (ADR 0165), as Godot's capture mode places it.
    const pose = poseWith(track, origin, d, CHECK_LENS);
    for (const k of [0, 1, 2] as const) {
      near(`lens eye at ${d} m [${k}]`, at.lens?.eye[k] ?? Number.NaN, pose.eye[k], TOLERANCE.metres);
      near(`lens forward at ${d} m [${k}]`, at.lens?.forward[k] ?? Number.NaN, pose.forward[k], TOLERANCE.unit);
      near(`lens up at ${d} m [${k}]`, at.lens?.up[k] ?? Number.NaN, pose.up[k], TOLERANCE.unit);
    }
    near(`plain at ${d} m`, at.plain, plainAt(track, origin, d), TOLERANCE.metres);
    const count = sections(track, origin, d, d + ROAD).length;
    if (at.sections !== count) failures.push(`sections from ${d} m: Godot ${at.sections}, road view ${count}`);
    const vertices = roadMesh(track, origin, d, d + ROAD, structures).count;
    if (at.vertices !== vertices) failures.push(`road vertices from ${d} m: Godot ${at.vertices}, road view ${vertices}`);
    if (terrain) {
      for (const z of terrain.zooms) {
        const [fx, fy] = tileXY(place.latitude, place.longitude, z);
        await terrain.load(z, Math.floor(fx), Math.floor(fy));
      }
      const height = terrain.heightAt(place.latitude, place.longitude);
      if (height === undefined || at.height === undefined) {
        if (height !== at.height) failures.push(`terrain at ${d} m: Godot ${at.height}, road view ${height}`);
      } else {
        near(`terrain at ${d} m`, at.height, height, TOLERANCE.metres);
      }
    }
    if (world && terrain) {
      const part = await world.around(place, WORLD_AROUND);
      const said = at.world ?? { buildings: [], trees: [] };
      const loadUnder = async (latitude: number, longitude: number) => {
        for (const z of terrain.zooms.filter((zoom) => zoom <= 15)) {
          const [fx, fy] = tileXY(latitude, longitude, z);
          await terrain.load(z, Math.floor(fx), Math.floor(fy));
        }
      };
      const buildings = new Map(said.buildings.map((b) => [b[0], b]));
      if (buildings.size !== part.buildings.length)
        failures.push(`buildings at ${d} m: Godot ${buildings.size}, road view ${part.buildings.length}`);
      for (const b of part.buildings) {
        const g = buildings.get(b.id);
        if (!g) {
          failures.push(`building ${b.id} at ${d} m: not in Godot`);
          continue;
        }
        for (const corner of b.footprint) await loadUnder(corner.latitude, corner.longitude);
        const ground = groundOf(terrain, b);
        near(`building ${b.id} height`, g[1], b.height, TOLERANCE.metres);
        if (g[2] !== b.roof || g[3] !== b.footprint.length)
          failures.push(`building ${b.id}: Godot ${g[2]} with ${g[3]} corners, road view ${b.roof} with ${b.footprint.length}`);
        if (ground !== undefined && g[4] !== null) near(`building ${b.id} ground`, g[4], ground, TOLERANCE.metres);
      }
      const trees = new Map(said.trees.map((t) => [t[0], t]));
      if (trees.size !== part.trees.length)
        failures.push(`trees at ${d} m: Godot ${trees.size}, road view ${part.trees.length}`);
      for (const t of part.trees) {
        const g = trees.get(t.id);
        if (!g) {
          failures.push(`tree ${t.id} at ${d} m: not in Godot`);
          continue;
        }
        near(`tree ${t.id} latitude`, g[1] as number, t.latitude, TOLERANCE.degrees);
        near(`tree ${t.id} longitude`, g[2] as number, t.longitude, TOLERANCE.degrees);
        near(`tree ${t.id} height`, g[3] as number, t.height, TOLERANCE.metres);
        near(`tree ${t.id} crown`, g[4] as number, t.crown, TOLERANCE.metres);
      }
    }
  }
  if (terrain) {
    const same = (a: readonly (readonly number[])[] | undefined, b: readonly (readonly number[])[]) =>
      JSON.stringify((a ?? []).map((s) => s.map((m) => Math.round(m * 1000)))) ===
      JSON.stringify(b.map((s) => s.map((m) => Math.round(m * 1000))));
    if (!same(godotSays.tunnels, structures.tunnels)) failures.push('the tunnels differ');
    if (!same(godotSays.bridges, structures.bridges)) failures.push('the bridges differ');
  }
  console.log(
    `${(track.length / 1000).toFixed(1)} km, ${godotSays.at.length} places${terrain ? ', with terrain' : ''}${world ? ' and world' : ''}: ` +
      (failures.length === 0 ? 'Godot builds the road as the road view does.' : `${failures.length} differences`),
  );
  for (const failure of failures) console.log(`  ${failure}`);
  process.exitCode = failures.length === 0 ? 0 : 1;
} finally {
  await rm(folder, { recursive: true, force: true });
}
