// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { buildTrack, EARTH_RADIUS, type Track } from '@ridrs/ride';
import {
  CLASS_COLOURS,
  classOfColour,
  directionOfPixel,
  type Lens,
  lensWith,
  type Origin,
  type Pose,
  pixelOfDirection,
  poseWith,
  roadFrameAt,
  type Vec3,
  VIEW_CLASSES,
} from '@ridrs/road-view';
import {
  classOverlap,
  FRAME_CLASSES,
  fitLens,
  type LensFit,
  type SkylineFrame,
  skylineOf,
} from '@ridrs/same-view';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The road view seen through a video's lens (ADR 0165), headless: the lens's pose on a straight,
 * climbing route, pixels and directions, the classes' colours, a picture's skyline, and the lens
 * of an invented video found from the skylines of its frames against a ridge of mountains.
 */

const PER_DEGREE = (Math.PI / 180) * EARTH_RADIUS;
const START: Origin = { latitude: 46.5, longitude: 10, elevation: 1000 };
const DEG = Math.PI / 180;

interface Video {
  lens: Lens;
  width: number;
  height: number;
  /** rad: each frame's own turn and tilt on top of the lens. */
  turns: number[];
  tilts: number[];
  distances: number[];
  /** Column ranges in each frame where trees hide the skyline. */
  hidden: boolean[][];
}

interface Scenario {
  track: Track;
  lens?: Lens;
  distance?: number;
  pose?: Pose;
  size?: readonly [number, number];
  picture?: { classes: Uint8Array; width: number; height: number };
  /** rad above the horizon of the ridge's crest, at an azimuth in rad from north. */
  ridge?: (azimuth: number) => number;
  video?: Video;
  fit?: LensFit;
}

const scenarios = new WeakMap<RidrsWorld, Scenario>();

function scenario(world: RidrsWorld): Scenario {
  const found = scenarios.get(world);
  assert.ok(found, 'no route was given');
  return found;
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const degrees = (rad: number) => rad / DEG;
/** rad of a direction above the horizon. */
const elevationOf = (v: Vec3) => Math.asin(v[1] / Math.hypot(v[0], v[1], v[2]));
/** rad from north, clockwise, of a direction seen from above (x east, z south). */
const azimuthOf = (v: Vec3) => Math.atan2(v[0], -v[2]);

function within(actual: number, expected: number, tolerance: number, what: string) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${what}: ${actual.toFixed(4)} instead of ${expected.toFixed(4)} ± ${tolerance}`,
  );
}

Given(
  'a GPX route due north for {int} m from {float}° N, {float}° E at {int} m, climbing {int} %, a point every {int} m',
  function (
    this: RidrsWorld,
    length: number,
    latitude: number,
    longitude: number,
    elevation: number,
    climb: number,
    every: number,
  ) {
    assert.deepEqual(
      [latitude, longitude, elevation],
      [START.latitude, START.longitude, START.elevation],
    );
    const points = [];
    for (let d = 0; d <= length; d += every) {
      points.push({
        latitude: latitude + d / PER_DEGREE,
        longitude,
        elevation: elevation + (d * climb) / 100,
        time: 0,
      });
    }
    scenarios.set(this, { track: buildTrack(points) });
  },
);

function lensFrom(
  height: number,
  side: number,
  turn: number,
  turnSide: string,
  tilt: number,
  tiltSide: string,
  roll: number,
  fovY = 60,
): Lens {
  return lensWith({
    fovY: fovY * DEG,
    height,
    side,
    yaw: (turnSide === 'right' ? 1 : -1) * turn * DEG,
    pitch: (tiltSide === 'up' ? 1 : -1) * tilt * DEG,
    roll: roll * DEG,
  });
}

When(
  'the road view is seen at {int} m through a lens {float} m above the road and {float} m right of its line, turned {float}° {word}, tilted {float}° {word} and rolled {float}° clockwise',
  function (
    this: RidrsWorld,
    distance: number,
    height: number,
    side: number,
    turn: number,
    turnSide: string,
    tilt: number,
    tiltSide: string,
    roll: number,
  ) {
    const s = scenario(this);
    s.lens = lensFrom(height, side, turn, turnSide, tilt, tiltSide, roll);
    s.distance = distance;
    s.pose = poseWith(s.track, START, distance, s.lens);
  },
);

When(
  'the road view is seen at {int} m through a lens {float} m above the road, set straight',
  function (this: RidrsWorld, distance: number, height: number) {
    const s = scenario(this);
    s.lens = lensWith({ height });
    s.distance = distance;
    s.pose = poseWith(s.track, START, distance, s.lens);
  },
);

When(
  'the road view is seen at {int} m through a lens of {float}° vertical field of view, {float} m above the road, turned {float}° {word}, tilted {float}° {word} and rolled {float}° clockwise, in a picture of {int} × {int}',
  function (
    this: RidrsWorld,
    distance: number,
    fovY: number,
    height: number,
    turn: number,
    turnSide: string,
    tilt: number,
    tiltSide: string,
    roll: number,
    width: number,
    pictureHeight: number,
  ) {
    const s = scenario(this);
    s.lens = lensFrom(height, 0, turn, turnSide, tilt, tiltSide, roll, fovY);
    s.distance = distance;
    s.pose = poseWith(s.track, START, distance, s.lens);
    s.size = [width, pictureHeight];
  },
);

function posed(s: Scenario): { pose: Pose; lens: Lens; distance: number } {
  assert.ok(s.pose && s.lens && s.distance !== undefined, 'no lens was given');
  return { pose: s.pose, lens: s.lens, distance: s.distance };
}

Then(
  "the eye lies {float} m above the road's line and {float} m to its right, within {int} cm",
  function (this: RidrsWorld, height: number, side: number, cm: number) {
    const s = scenario(this);
    const { pose, distance } = posed(s);
    const road = roadFrameAt(s.track, START, distance);
    const off: Vec3 = [
      pose.eye[0] - road.centre[0],
      pose.eye[1] - road.centre[1],
      pose.eye[2] - road.centre[2],
    ];
    within(dot(off, road.up), height, cm / 100, 'm above the road');
    within(dot(off, road.right), side, cm / 100, 'm right of the line');
    within(dot(off, road.along), 0, cm / 100, 'm along the road');
  },
);

Then(
  "the view looks {float}° right of the road's direction, within {float}°",
  function (this: RidrsWorld, turn: number, tolerance: number) {
    const s = scenario(this);
    const { pose, distance } = posed(s);
    const road = roadFrameAt(s.track, START, distance);
    const turned = degrees(azimuthOf(pose.forward) - azimuthOf(road.along));
    within(turned, turn, tolerance, '° right of the road');
  },
);

Then(
  'the view rises {float}° more steeply than the road climbs, within {float}°',
  function (this: RidrsWorld, tilt: number, tolerance: number) {
    const s = scenario(this);
    const { pose, distance } = posed(s);
    const road = roadFrameAt(s.track, START, distance);
    within(
      degrees(elevationOf(pose.forward) - elevationOf(road.along)),
      tilt,
      tolerance,
      '° above the road',
    );
  },
);

Then(
  "the view's top leans {float}° to the right, within {float}°",
  function (this: RidrsWorld, roll: number, tolerance: number) {
    const s = scenario(this);
    const { pose, lens, distance } = posed(s);
    const unrolled = poseWith(s.track, START, distance, { ...lens, roll: 0 });
    // The angle from the unrolled top to the top, about the view's direction, to the right
    // positive: right = forward × up, so (up₀ × up) · forward is the sine of a lean to the right.
    const leaned = Math.atan2(
      dot(cross(unrolled.up, pose.up), pose.forward),
      dot(unrolled.up, pose.up),
    );
    within(degrees(leaned), roll, tolerance, '° the top leans right');
  },
);

Then(
  "the view looks along the road's direction and climbs as the road does, within {float}°",
  function (this: RidrsWorld, tolerance: number) {
    const s = scenario(this);
    const { pose, distance } = posed(s);
    const road = roadFrameAt(s.track, START, distance);
    within(
      degrees(Math.acos(Math.min(1, dot(pose.forward, road.along)))),
      0,
      tolerance,
      '° off the road',
    );
  },
);

Then(
  "every {int}th pixel's direction lands on that pixel again, within {float} px",
  function (this: RidrsWorld, step: number, tolerance: number) {
    const s = scenario(this);
    const { pose, lens } = posed(s);
    const [width, height] = s.size ?? [0, 0];
    let worst = 0;
    for (let i = 0; i < width * height; i += step) {
      const x = (i % width) + 0.5;
      const y = Math.floor(i / width) + 0.5;
      const back = pixelOfDirection(
        pose,
        lens.fovY,
        width,
        height,
        directionOfPixel(pose, lens.fovY, width, height, x, y),
      );
      assert.ok(back, `the direction of pixel ${x}, ${y} lies behind the lens`);
      worst = Math.max(worst, Math.hypot(back[0] - x, back[1] - y));
    }
    assert.ok(worst <= tolerance, `a pixel came back ${worst.toFixed(4)} px off`);
  },
);

Then("the picture's centre looks in the lens's direction", function (this: RidrsWorld) {
  const s = scenario(this);
  const { pose, lens } = posed(s);
  const [width, height] = s.size ?? [0, 0];
  const centre = directionOfPixel(pose, lens.fovY, width, height, width / 2, height / 2);
  within(degrees(Math.acos(Math.min(1, dot(centre, pose.forward)))), 0, 1e-6, '° off the lens');
});

Then('the road view draws the classes {string} each in a colour of its own', (names: string) => {
  assert.deepEqual([...VIEW_CLASSES], names.split(', '));
  const colours = VIEW_CLASSES.map((c) => CLASS_COLOURS[c].join(','));
  assert.equal(new Set(colours).size, colours.length, 'two classes share a colour');
});

Then(
  "a pixel of each class's colour reads as that class, also blended {int} % with any other class's colour",
  (percent: number) => {
    const share = percent / 100;
    for (const own of VIEW_CLASSES) {
      const [r, g, b] = CLASS_COLOURS[own];
      assert.equal(classOfColour(r, g, b), own);
      for (const other of VIEW_CLASSES) {
        const [r2, g2, b2] = CLASS_COLOURS[other];
        const mix = (p: number, q: number) => Math.round(p * (1 - share) + q * share);
        assert.equal(
          classOfColour(mix(r, r2), mix(g, g2), mix(b, b2)),
          own,
          `${own} blended with ${other}`,
        );
      }
    }
  },
);

Given(
  'a picture of classes {int} × {int}: sky above row {int} in columns {int} to {int} and above row {int} in columns {int} to {int}, terrain below, and terrain up to the top in columns {int} to {int}',
  function (
    this: RidrsWorld,
    width: number,
    height: number,
    rowA: number,
    fromA: number,
    toA: number,
    rowB: number,
    fromB: number,
    toB: number,
    fromC: number,
    toC: number,
  ) {
    const sky = VIEW_CLASSES.indexOf('sky');
    const terrain = VIEW_CLASSES.indexOf('terrain');
    const classes = new Uint8Array(width * height).fill(terrain);
    for (let x = 0; x < width; x += 1) {
      const row = x >= fromA && x <= toA ? rowA : x >= fromB && x <= toB ? rowB : 0;
      if (x >= fromC && x <= toC) continue;
      for (let y = 0; y < row; y += 1) classes[y * width + x] = sky;
    }
    scenario(this).picture = { classes, width, height };
  },
);

Then(
  'its skyline lies at row {int} in columns {int} to {int} and at row {int} in columns {int} to {int} and {int} to {int}',
  function (
    this: RidrsWorld,
    rowA: number,
    fromA: number,
    toA: number,
    rowB: number,
    fromB: number,
    toB: number,
    fromC: number,
    toC: number,
  ) {
    const p = scenario(this).picture;
    assert.ok(p);
    const skyline = skylineOf(p.classes, p.width, p.height);
    for (let x = fromA; x <= toA; x += 1) assert.equal(skyline[x], rowA, `column ${x}`);
    for (const [from, to] of [
      [fromB, toB],
      [fromC, toC],
    ] as const) {
      for (let x = from; x <= to; x += 1) assert.equal(skyline[x], rowB, `column ${x}`);
    }
  },
);

Then(
  'columns {int} to {int} have no skyline',
  function (this: RidrsWorld, from: number, to: number) {
    const p = scenario(this).picture;
    assert.ok(p);
    const skyline = skylineOf(p.classes, p.width, p.height);
    for (let x = from; x <= to; x += 1) assert.equal(skyline[x], -1, `column ${x}`);
  },
);

Given(
  'a ridge of mountains far around the route, its crest between {int}° and {int}° above the horizon',
  function (this: RidrsWorld, low: number, high: number) {
    const mid = (low + high) / 2;
    const half = (high - low) / 2;
    // Two waves that never add up to more than `half`: a crest with shapes to recognise.
    scenario(this).ridge = (az) =>
      (mid + half * (0.6 * Math.sin(3 * az) + 0.4 * Math.sin(7 * az + 1))) * DEG;
  },
);

Given(
  'a video filmed through a lens of {float}° vertical field of view, {float} m above the road and {float} m right of its line, turned {float}° {word}, tilted {float}° {word} and rolled {float}° clockwise',
  function (
    this: RidrsWorld,
    fovY: number,
    height: number,
    side: number,
    turn: number,
    turnSide: string,
    tilt: number,
    tiltSide: string,
    roll: number,
  ) {
    const s = scenario(this);
    s.video = {
      lens: lensFrom(height, side, turn, turnSide, tilt, tiltSide, roll, fovY),
      width: 0,
      height: 0,
      turns: [],
      tilts: [],
      distances: [],
      hidden: [],
    };
  },
);

Given(
  'its frames every {int} m from {int} m to {int} m, in pictures of {int} × {int}, each turned up to {float}° and tilted up to {float}° more than the lens',
  function (
    this: RidrsWorld,
    every: number,
    from: number,
    to: number,
    width: number,
    height: number,
    turn: number,
    tilt: number,
  ) {
    const v = scenario(this).video;
    assert.ok(v);
    v.width = width;
    v.height = height;
    const n = Math.floor((to - from) / every) + 1;
    for (let k = 0; k < n; k += 1) {
      v.distances.push(from + k * every);
      // Whole periods over the frames: the frames' own turns and tilts are zero in the mean.
      v.turns.push(turn * DEG * Math.sin((2 * Math.PI * 3 * k) / n));
      v.tilts.push(tilt * DEG * Math.cos((2 * Math.PI * 7 * k) / n));
      v.hidden.push(new Array(width).fill(false));
    }
  },
);

Given(
  'in each frame trees hide the skyline in a fifth of its columns',
  function (this: RidrsWorld) {
    const v = scenario(this).video;
    assert.ok(v);
    v.hidden.forEach((hidden, k) => {
      for (let x = 0; x < v.width; x += 1) hidden[x] = (Math.floor(x / 16) + k) % 5 === 0;
    });
  },
);

/** The first row from the top whose pixel shows the ridge, not the sky; -1 where none does. */
function skylineOfRidge(
  pose: Pose,
  lens: Lens,
  width: number,
  height: number,
  ridge: (az: number) => number,
) {
  const out = new Int32Array(width).fill(-1);
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) {
      const d = directionOfPixel(pose, lens.fovY, width, height, x + 0.5, y + 0.5);
      if (elevationOf(d) <= ridge(azimuthOf(d))) {
        out[x] = y === 0 ? -1 : y;
        break;
      }
    }
  }
  return out;
}

When(
  "the lens is fitted from the frames' skylines and the road view's, starting from {float}°, set straight",
  function (this: RidrsWorld, fovY: number) {
    const s = scenario(this);
    const { video: v, ridge } = s;
    assert.ok(v && ridge);
    // The road view's skyline: the ridge's crest every 0.1°, as far off as the terrain is drawn.
    const crest: Vec3[] = [];
    for (let a = 0; a < 3600; a += 1) {
      const az = (a / 10) * DEG;
      const el = ridge(az);
      crest.push([Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)]);
    }
    const frames: SkylineFrame[] = v.distances.map((distance, k) => {
      const lens = {
        ...v.lens,
        yaw: v.lens.yaw + (v.turns[k] as number),
        pitch: v.lens.pitch + (v.tilts[k] as number),
      };
      const pose = poseWith(s.track, START, distance, lens);
      const skyline = skylineOfRidge(pose, lens, v.width, v.height, ridge);
      const hidden = v.hidden[k] as boolean[];
      // Trees stand higher than the crest behind them where they hide it.
      for (let x = 0; x < v.width; x += 1)
        if (hidden[x] && (skyline[x] as number) >= 0)
          skyline[x] = Math.max(-1, (skyline[x] as number) - 25);
      return { distance, skyline, ridge: crest };
    });
    s.fit = fitLens(
      s.track,
      START,
      frames,
      v.width,
      v.height,
      lensWith({ fovY: fovY * DEG, height: v.lens.height, side: v.lens.side }),
    );
  },
);

function fitted(s: Scenario): { fit: LensFit; video: Video } {
  assert.ok(s.fit && s.video, 'no lens was fitted');
  return { fit: s.fit, video: s.video };
}

Then('the field of view is found within {float}°', function (this: RidrsWorld, tolerance: number) {
  const { fit, video } = fitted(scenario(this));
  within(degrees(fit.lens.fovY), degrees(video.lens.fovY), tolerance, '° field of view');
});

Then(
  'the turn, the tilt and the roll are found within {float}°',
  function (this: RidrsWorld, tolerance: number) {
    const { fit, video } = fitted(scenario(this));
    within(degrees(fit.lens.yaw), degrees(video.lens.yaw), tolerance, '° turn');
    within(degrees(fit.lens.pitch), degrees(video.lens.pitch), tolerance, '° tilt');
    within(degrees(fit.lens.roll), degrees(video.lens.roll), tolerance, '° roll');
  },
);

Then(
  "each frame's own turn and tilt are found within {float}°",
  function (this: RidrsWorld, tolerance: number) {
    const { fit, video } = fitted(scenario(this));
    fit.frames.forEach((frame, k) => {
      within(
        degrees(frame.yaw),
        degrees(video.turns[k] as number),
        tolerance,
        `° turn of frame ${k}`,
      );
      within(
        degrees(frame.pitch),
        degrees(video.tilts[k] as number),
        tolerance,
        `° tilt of frame ${k}`,
      );
    });
  },
);

Then(
  "the skyline's median error is below {int} px, the hidden columns left out",
  function (this: RidrsWorld, px: number) {
    const { fit } = fitted(scenario(this));
    assert.ok(fit.median < px, `median ${fit.median.toFixed(3)} px`);
  },
);

/* The class score (ADR 0168, brief 21 W7): per view class the overlap of a segmented frame and the view. */

const pictures = new WeakMap<object, { frame?: Uint8Array; view?: Uint8Array; size: number }>();

/** Rows `from` to `to` of a `size` × `size` picture of class indices set to `index`. */
function paint(rows: string, size: number, names: readonly string[]): Uint8Array {
  const out = new Uint8Array(size * size).fill(255);
  for (const part of rows.split(/, | and /)) {
    const m = /^(\w+) in rows? (\d+)(?: to (\d+))?$/.exec(part.trim());
    assert.ok(m, `cannot read "${part}"`);
    const index = names.indexOf(m[1] as string);
    assert.ok(index >= 0, `no class ${m[1]}`);
    for (let y = Number(m[2]); y <= Number(m[3] ?? m[2]); y += 1)
      out.fill(index, y * size, (y + 1) * size);
  }
  return out;
}

Given(
  'a segmented frame {int} × {int} with {}',
  function (this: object, size: number, _height: number, rows: string) {
    pictures.set(this, { size, frame: paint(rows, size, FRAME_CLASSES) });
  },
);

Given(
  'the view in classes {int} × {int} with {}',
  function (this: object, size: number, _height: number, rows: string) {
    const found = pictures.get(this);
    assert.ok(found, 'no frame was given');
    found.view = paint(rows, size, VIEW_CLASSES);
  },
);

function overlaps(world: object) {
  const found = pictures.get(world);
  assert.ok(found?.frame && found.view, 'no frame and view were given');
  return classOverlap(found.frame, found.view);
}

Then(
  'the overlap of the sky is {float}, of the trees {float}, of the buildings {float} and of the road {float}',
  function (this: object, sky: number, tree: number, building: number, road: number) {
    const o = overlaps(this);
    within(o.sky as number, sky, 1e-9, 'sky');
    within(o.tree as number, tree, 1e-9, 'trees');
    within(o.building as number, building, 1e-9, 'buildings');
    within(o.road as number, road, 1e-9, 'road');
  },
);

Then('the terrain, which neither shows, has no overlap', function (this: object) {
  assert.equal(overlaps(this).terrain, undefined);
});

Then("the frame's classes are those video2gpx's segmentation writes, in its order", async () => {
  const source = await readFile(
    resolve(
      import.meta.dirname,
      '../../apps/video2gpx/research/route-shape-matching/rsm/world/segment.py',
    ),
    'utf8',
  );
  const found = /^CLASSES = \(([^)]*)\)/m.exec(source);
  assert.ok(found, 'segment.py names no CLASSES');
  const names = [...(found[1] as string).matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, [...FRAME_CLASSES]);
});
