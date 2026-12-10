// SPDX-License-Identifier: AGPL-3.0-or-later

// The same-view tool (brief 21, stage 1; ADR 0165): a route's video against the road view seen
// through the video's lens.
//
//   pnpm same-view frames  --route <route folder> --video <video folder> --out <run> [--from 0] [--to 2000] [--every 100] [--width 1280]
//   (segment the frames: python -m rsm.world.segment --frames <run>/frames --out <run>/classes, in video2gpx)
//   pnpm same-view compare --run <run> [--height 1.3] [--side 1.6] [--fov 60]
//   pnpm same-view serve   --run <run>
//
// `frames` takes a frame of the video at every `every` m the route world shows it, at the second
// the route world shows there. `compare` finds the video's lens from the skylines and draws the road
// view through it at every frame, with a gallery to score each pair; Godot's route scene draws the
// road view in its capture mode (apps/godot-route, ADR 0166). `serve` shows the gallery and
// keeps the scores in `<run>/scores.json`.

import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { Track } from '@ridrs/ride';
import {
  classOfColour,
  directionOfPixel,
  type Lens,
  lensWith,
  type Origin,
  poseWith,
  type Vec3,
  VIEW_CLASSES,
} from '@ridrs/road-view';
import { classOverlap, fitLens, type SkylineFrame, skylineOf } from '@ridrs/same-view';
import { decode } from 'fast-png';
import { serveFiles } from './files.ts';
import { galleryHtml, type PairResult } from './gallery.ts';
import { capture, readRgba, type Shot } from './godot.ts';
import { openRoute, placeVideo, timeAt } from './route.ts';

const DEG = Math.PI / 180;

/** The lens the road view's skyline is drawn through to compare: wide, so a video's view lies in it. */
const WIDE = Object.freeze({ fovY: 80 * DEG, width: 1280, height: 720 });

/** What `frames` writes and `compare` reads. */
interface Run {
  readonly route: string;
  readonly video: string;
  readonly videoId: string;
  readonly origin: Origin;
  readonly width: number;
  readonly height: number;
  readonly frames: readonly { distance: number; time: number; frame: string }[];
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    route: { type: 'string' },
    video: { type: 'string' },
    out: { type: 'string' },
    run: { type: 'string' },
    from: { type: 'string', default: '0' },
    to: { type: 'string', default: '2000' },
    every: { type: 'string', default: '100' },
    width: { type: 'string', default: '1280' },
    height: { type: 'string', default: '1.3' },
    side: { type: 'string', default: '1.6' },
    fov: { type: 'string', default: '60' },
    port: { type: 'string', default: '4720' },
    world: { type: 'string' },
  },
});

const need = (value: string | undefined, name: string): string => {
  if (!value) {
    console.error(`--${name} is needed`);
    process.exit(2);
  }
  return resolve(value);
};

/**
 * A route folder's files: its GPX, its `segments.json`, and its terrain and world where it has
 * them (`--world` names another world file).
 */
function routeFiles(routeFolder: string) {
  const gpx = join(routeFolder, 'route.gpx');
  const segments = join(routeFolder, 'segments.json');
  if (!existsSync(gpx) || !existsSync(segments))
    throw new Error(`${routeFolder} holds no route.gpx and segments.json`);
  const terrain = join(routeFolder, 'terrain.pmtiles');
  const world = values.world ? resolve(values.world) : join(routeFolder, 'world.pmtiles');
  return {
    id: `${basename(resolve(routeFolder, '..'))}/${basename(routeFolder)}`,
    gpx,
    segments,
    terrain: existsSync(terrain) ? terrain : undefined,
    world: existsSync(world) ? world : undefined,
  };
}

async function frames() {
  const routeFolder = need(values.route, 'route');
  const videoFolder = need(values.video, 'video');
  const out = need(values.out, 'out');
  const [from, to, every, width] = [values.from, values.to, values.every, values.width].map(
    Number,
  ) as [number, number, number, number];
  const videoId = basename(videoFolder);
  await mkdir(join(out, 'frames'), { recursive: true });
  const files = routeFiles(routeFolder);
  const opened = await openRoute(files.id, files.gpx, files.segments);
  const served = await serveFiles();
  try {
    const names = (await readdir(videoFolder)).filter((n) => !n.startsWith('.'));
    const offered = Object.fromEntries(
      names.map((n) => [n, served.offer(`video/${videoId}`, n, join(videoFolder, n))]),
    );
    const placed = await placeVideo(opened, { id: videoId, files: offered });
    console.log(
      `video ${videoId}: ${placed.from.toFixed(0)}–${placed.to.toFixed(0)} m by ${placed.by}, ${placed.pieces.length} pieces`,
    );
    const video = names.find((n) =>
      ['.mp4', '.mkv', '.webm', '.mov'].includes(extname(n).toLowerCase()),
    );
    if (!video) throw new Error(`${videoFolder} holds no video`);
    const taken: Run['frames'][number][] = [];
    let height = 0;
    for (let d = from; d <= to; d += every) {
      const time = timeAt(placed, d);
      if (time === undefined) {
        console.log(`${d} m: the road, no video`);
        continue;
      }
      const frame = `frames/m${String(Math.round(d)).padStart(6, '0')}.jpg`;
      const done = spawnSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-ss',
        time.toFixed(3),
        '-i',
        join(videoFolder, video),
        '-frames:v',
        '1',
        '-vf',
        `scale=${width}:-2`,
        '-q:v',
        '3',
        join(out, frame),
      ]);
      if (done.status !== 0) throw new Error(`ffmpeg: ${done.stderr.toString()}`);
      if (!height) {
        const probe = spawnSync('ffprobe', [
          '-v',
          'error',
          '-show_entries',
          'stream=height',
          '-of',
          'csv=p=0',
          join(out, frame),
        ]);
        height = Number(probe.stdout.toString().trim());
      }
      taken.push({ distance: d, time, frame });
      console.log(`${d} m: ${time.toFixed(2)} s`);
    }
    const first = opened.track.points[0] as Track['points'][number];
    const run: Run = {
      route: routeFolder,
      video: videoFolder,
      videoId,
      origin: { latitude: first.latitude, longitude: first.longitude, elevation: first.elevation },
      width,
      height,
      frames: taken,
    };
    await writeFile(join(out, 'run.json'), JSON.stringify(run, null, 1));
    console.log(
      `${taken.length} frames in ${out}; segment them next (rsm.world.segment), then compare`,
    );
  } finally {
    await served.close();
  }
}

/** Class indices of the road view's class picture (RGBA, rows from the top). */
function viewClasses(rgba: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      out[y * width + x] = VIEW_CLASSES.indexOf(
        classOfColour(rgba[i] as number, rgba[i + 1] as number, rgba[i + 2] as number),
      );
    }
  }
  return out;
}

/** The classes of a picture Godot drew in them. */
async function classesOf(path: string, width: number, height: number) {
  const png = await readRgba(path);
  if (png.width !== width || png.height !== height)
    throw new Error(`${path}: ${png.width} × ${png.height}, not ${width} × ${height}`);
  return viewClasses(png.data, width, height);
}

/** The directions of a picture's skyline seen through `lens` at `distance`. */
function ridgeOf(
  track: Track,
  origin: Origin,
  distance: number,
  lens: Lens,
  classes: Uint8Array,
  width: number,
  height: number,
): Vec3[] {
  const skyline = skylineOf(classes, width, height, VIEW_CLASSES.indexOf('sky'));
  const pose = poseWith(track, origin, distance, lens);
  const out: Vec3[] = [];
  for (let x = 0; x < width; x += 1) {
    const row = skyline[x] as number;
    if (row >= 0) out.push(directionOfPixel(pose, lens.fovY, width, height, x + 0.5, row));
  }
  return out;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? (sorted[sorted.length >> 1] as number) : Number.NaN;
};

async function compare() {
  const dir = need(values.run, 'run');
  const run = JSON.parse(await readFile(join(dir, 'run.json'), 'utf8')) as Run;
  const files = routeFiles(run.route);
  const { track } = await openRoute(files.id, files.gpx, files.segments);
  const origin = run.origin;
  const start = lensWith({
    fovY: Number(values.fov) * DEG,
    height: Number(values.height),
    side: Number(values.side),
  });
  const { width, height } = run;
  const route = { gpx: files.gpx, terrain: files.terrain, world: files.world };
  const frameClasses: Uint8Array[] = [];
  const stemOf = (f: Run['frames'][number]) => basename(f.frame, extname(f.frame));
  await mkdir(join(dir, 'render'), { recursive: true });
  {
    // The frames' skylines from their classes, the road view's from a wide picture there.
    const wide = lensWith({ ...start, fovY: WIDE.fovY });
    const wideOf = (f: Run['frames'][number]) => join(dir, 'render', `${stemOf(f)}.wide.png`);
    await capture(
      route,
      run.frames.map(
        (f): Shot => ({
          distance: f.distance,
          lens: wide,
          width: WIDE.width,
          height: WIDE.height,
          classes: true,
          out: wideOf(f),
        }),
      ),
    );
    const skylines: SkylineFrame[] = [];
    for (const f of run.frames) {
      const png = decode(await readFile(join(dir, 'classes', `${stemOf(f)}.png`)));
      if (png.width !== width || png.height !== height)
        throw new Error(`${f.frame}: classes of ${png.width} × ${png.height}`);
      const frameSkyline = skylineOf(png.data as Uint8Array, width, height, 0);
      frameClasses.push(png.data as Uint8Array);
      const classes = await classesOf(wideOf(f), WIDE.width, WIDE.height);
      skylines.push({
        distance: f.distance,
        skyline: frameSkyline,
        ridge: ridgeOf(track, origin, f.distance, wide, classes, WIDE.width, WIDE.height),
      });
    }
    console.log('');
    const t0 = Date.now();
    const fit = fitLens(track, origin, skylines, width, height, start);
    const lens = fit.lens;
    console.log(
      `lens: ${(lens.fovY / DEG).toFixed(2)}° high, turned ${(lens.yaw / DEG).toFixed(2)}°, tilted ${(lens.pitch / DEG).toFixed(2)}°, rolled ${(lens.roll / DEG).toFixed(2)}°; ` +
        `skyline ${fit.median.toFixed(2)} px (median), ${(fit.kept * 100).toFixed(0)} % of ${fit.columns} columns kept; ${((Date.now() - t0) / 1000).toFixed(1)} s`,
    );
    // Each pair: the road view through the lens with the frame's own turn and tilt, in colour and classes.
    const lensOf = (k: number) => {
      const own = fit.frames[k] as { yaw: number; pitch: number };
      return { ...lens, yaw: lens.yaw + own.yaw, pitch: lens.pitch + own.pitch };
    };
    await capture(
      route,
      run.frames.flatMap((f, k): Shot[] =>
        [false, true].map((classes) => ({
          distance: f.distance,
          lens: lensOf(k),
          width,
          height,
          classes,
          out: join(dir, 'render', `${stemOf(f)}${classes ? '.classes' : ''}.png`),
        })),
      ),
    );
    const pairs: PairResult[] = [];
    for (const [k, f] of run.frames.entries()) {
      const stem = stemOf(f);
      const classes = await classesOf(join(dir, 'render', `${stem}.classes.png`), width, height);
      const rendered = skylineOf(classes, width, height, VIEW_CLASSES.indexOf('sky'));
      const filmed = skylines[k]?.skyline as Int32Array;
      const off: number[] = [];
      let skyBoth = 0;
      let skyEither = 0;
      for (let x = 0; x < width; x += 1) {
        const a = rendered[x] as number;
        const b = filmed[x] as number;
        if (a >= 0 && b >= 0) off.push(Math.abs(a - b));
        skyBoth += Math.max(0, Math.min(a, b));
        skyEither += Math.max(0, a, b);
      }
      pairs.push({
        distance: f.distance,
        time: f.time,
        frame: f.frame,
        render: `render/${stem}.png`,
        overlap: classOverlap(frameClasses[k] as Uint8Array, classes),
        skylineMedian: median(off),
        skyIoU: skyEither ? skyBoth / skyEither : Number.NaN,
        renderedSkyline: [...rendered],
        filmedSkyline: [...filmed],
      });
    }
    const result = {
      video: run.videoId,
      lens: {
        fovY: lens.fovY / DEG,
        yaw: lens.yaw / DEG,
        pitch: lens.pitch / DEG,
        roll: lens.roll / DEG,
        height: lens.height,
        side: lens.side,
      },
      frames: fit.frames.map((f) => ({ yaw: f.yaw / DEG, pitch: f.pitch / DEG })),
      median: fit.median,
      kept: fit.kept,
      columns: fit.columns,
      world: files.world ?? null,
      // Per class the median overlap over the pairs that show it (brief 21 W7, the class score).
      overlap: Object.fromEntries(
        VIEW_CLASSES.map((c) => {
          const shown = pairs.map((p) => p.overlap[c]).filter((o) => o !== undefined);
          return [c, shown.length ? median(shown) : null];
        }),
      ),
    };
    await writeFile(join(dir, 'lens.json'), JSON.stringify(result, null, 1));
    await writeFile(
      join(dir, 'pairs.json'),
      JSON.stringify(
        pairs.map(({ renderedSkyline, filmedSkyline, ...p }) => p),
        null,
        1,
      ),
    );
    await writeFile(
      join(dir, 'gallery.html'),
      galleryHtml(run.videoId, result.lens, pairs, width, height),
    );
    console.log(
      `median skyline per pair: ${median(pairs.map((p) => p.skylineMedian)).toFixed(1)} px; overlap per class: ` +
        VIEW_CLASSES.map((c) => `${c} ${result.overlap[c]?.toFixed(2) ?? '–'}`).join(', ') +
        `; gallery: ${join(dir, 'gallery.html')}`,
    );
  }
}

async function serve() {
  const dir = need(values.run, 'run');
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.json': 'application/json',
  };
  const server = createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
    if (req.method === 'POST' && url === '/scores') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        JSON.parse(body);
        void writeFile(join(dir, 'scores.json'), body).then(() => res.writeHead(204).end());
      });
      return;
    }
    const path = join(dir, url === '/' ? 'gallery.html' : url);
    if (!path.startsWith(dir) || !existsSync(path)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' });
    createReadStream(path).pipe(res);
  });
  server.listen(Number(values.port), '127.0.0.1', () =>
    console.log(`http://127.0.0.1:${values.port}/`),
  );
}

const command = positionals[0];
if (command === 'frames') await frames();
else if (command === 'compare') await compare();
else if (command === 'serve') await serve();
else {
  console.error('Usage: pnpm same-view frames|compare|serve …');
  process.exit(2);
}
