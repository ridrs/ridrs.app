// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { buildTrack, EARTH_RADIUS, type Track } from '@ridrs/ride';
import {
  cameraAt,
  type Origin,
  plainAt,
  ROAD,
  RoadWindow,
  type Section,
  sectionAt,
  sections,
} from '@ridrs/road-view';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The road view's geometry (ADR 0160), headless: a route like an OSM way, the road built around
 * the rider, and the rider riding it frame by frame at a steady speed, as the route world draws it.
 */

const PER_DEGREE = (Math.PI / 180) * EARTH_RADIUS;
const START: Origin = { latitude: 46.5, longitude: 10, elevation: 1000 };

interface Frame {
  readonly distance: number;
  readonly eye: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  /** rad, the view's direction seen from above. */
  readonly yaw: number;
  /** m in the frame of `START`. */
  readonly plain: number;
  readonly built: number;
  readonly from: number;
  readonly to: number;
}

interface Scenario {
  track: Track;
  /** m of the route where the curve begins and ends. */
  curve: readonly [number, number];
  /** The GPX's points in the frame of `START`, x east and z south. */
  line: readonly (readonly [number, number])[];
  windows: Section[][];
  frames: Frame[];
  fps: number;
}

const scenarios = new WeakMap<RidrsWorld, Scenario>();

function scenario(world: RidrsWorld): Scenario {
  const found = scenarios.get(world);
  assert.ok(found, 'no route was given');
  return found;
}

Given(
  'a GPX route like an OSM way: {int} m due north, a curve to the right of {int}° in corners of {int}° every {int} m, then {int} m due east, a point every {int} m, climbing {int} % with heights rounded to {float} m',
  function (
    this: RidrsWorld,
    north: number,
    turn: number,
    corner: number,
    every: number,
    east: number,
    spacing: number,
    climb: number,
    rounding: number,
  ) {
    // The corners of the way, then points every `spacing` m along its straight pieces.
    const corners: [number, number][] = [[0, 0]];
    let heading = 0; // rad from north, to the right
    const add = (length: number) => {
      const [x, y] = corners.at(-1) as [number, number];
      corners.push([x + Math.sin(heading) * length, y + Math.cos(heading) * length]);
    };
    add(north);
    const pieces = turn / corner;
    for (let i = 0; i < pieces; i += 1) {
      heading += (corner * Math.PI) / 180;
      add(every);
    }
    add(east);
    const points: [number, number][] = [];
    for (let i = 0; i + 1 < corners.length; i += 1) {
      const [ax, ay] = corners[i] as [number, number];
      const [bx, by] = corners[i + 1] as [number, number];
      const length = Math.hypot(bx - ax, by - ay);
      const n = Math.round(length / spacing);
      for (let k = 0; k < n; k += 1)
        points.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
    }
    points.push(corners.at(-1) as [number, number]);
    let distance = 0;
    const track = buildTrack(
      points.map(([x, y], i) => {
        if (i > 0) {
          const [px, py] = points[i - 1] as [number, number];
          distance += Math.hypot(x - px, y - py);
        }
        const height = 1000 + (distance * climb) / 100;
        return {
          latitude: START.latitude + y / PER_DEGREE,
          longitude:
            START.longitude + x / (PER_DEGREE * Math.cos((START.latitude * Math.PI) / 180)),
          elevation: Math.round(height / rounding) * rounding,
          time: 0,
        };
      }),
    );
    scenarios.set(this, {
      track,
      curve: [north, north + pieces * every],
      line: points.map(([x, y]) => [x, -y] as const),
      windows: [],
      frames: [],
      fps: 60,
    });
  },
);

When('the road is built around {int} m', function (this: RidrsWorld, at: number) {
  const s = scenario(this);
  s.windows.push(sections(s.track, START, at - 60, at + 1800));
});

When(
  'the road is built around {int} m and around {int} m',
  function (this: RidrsWorld, first: number, second: number) {
    const s = scenario(this);
    for (const at of [first, second]) s.windows.push(sections(s.track, START, at - 60, at + 1800));
  },
);

When(
  'the rider rides from {int} m to {int} m at {int} m\\/s, {int} frames a second',
  function (this: RidrsWorld, from: number, to: number, speed: number, fps: number) {
    const s = scenario(this);
    s.fps = fps;
    const window = new RoadWindow(s.track);
    for (let distance = from; distance <= to; distance += speed / fps) {
      const built = window.at(distance);
      const camera = cameraAt(s.track, START, distance);
      s.frames.push({
        distance,
        eye: camera.eye,
        target: camera.target,
        yaw: Math.atan2(camera.target[0] - camera.eye[0], -(camera.target[2] - camera.eye[2])),
        plain: plainAt(s.track, START, distance),
        built: built.built,
        from: built.from,
        to: built.to,
      });
    }
  },
);

/** The direction of the road at a cross section, seen from above (rad). */
const headingOf = (section: Section) => Math.atan2(section.right[2], section.right[0]);

Then(
  'from cross section to cross section along the curve the road turns by at most {int}°',
  function (this: RidrsWorld, most: number) {
    const s = scenario(this);
    const all = (s.windows[0] ?? []).filter(
      ({ distance }) => distance >= s.curve[0] - 40 && distance <= s.curve[1] + 40,
    );
    assert.ok(all.length > 10, 'no cross sections along the curve');
    let worst = 0;
    for (let i = 1; i < all.length; i += 1) {
      let turn = headingOf(all[i] as Section) - headingOf(all[i - 1] as Section);
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      worst = Math.max(worst, Math.abs((turn * 180) / Math.PI));
    }
    assert.ok(worst <= most, `the road turns by ${worst.toFixed(2)}° between two cross sections`);
  },
);

Then("the road's centre lies within {int} m of the GPX", function (this: RidrsWorld, most: number) {
  const s = scenario(this);
  let worst = 0;
  for (const { centre } of s.windows[0] ?? []) {
    let nearest = Number.POSITIVE_INFINITY;
    for (let i = 0; i + 1 < s.line.length; i += 1) {
      const [ax, az] = s.line[i] as readonly [number, number];
      const [bx, bz] = s.line[i + 1] as readonly [number, number];
      const dx = bx - ax;
      const dz = bz - az;
      const f = Math.min(
        1,
        Math.max(0, ((centre[0] - ax) * dx + (centre[2] - az) * dz) / (dx * dx + dz * dz || 1)),
      );
      nearest = Math.min(nearest, Math.hypot(centre[0] - ax - dx * f, centre[2] - az - dz * f));
    }
    worst = Math.max(worst, nearest);
  }
  assert.ok(worst <= most, `the road's centre lies ${worst.toFixed(2)} m beside the GPX`);
});

Then(
  "from frame to frame the eye's vertical speed changes by less than {float} m\\/s",
  function (this: RidrsWorld, most: number) {
    const s = scenario(this);
    const dt = 1 / s.fps;
    let worst = 0;
    let at = 0;
    for (let i = 2; i < s.frames.length; i += 1) {
      const [a, b, c] = [s.frames[i - 2], s.frames[i - 1], s.frames[i]] as [Frame, Frame, Frame];
      const jump = Math.abs((c.eye[1] - b.eye[1]) / dt - (b.eye[1] - a.eye[1]) / dt);
      if (jump > worst) {
        worst = jump;
        at = c.distance;
      }
    }
    assert.ok(
      worst < most,
      `the eye's vertical speed jumps by ${worst.toFixed(3)} m/s at ${at.toFixed(1)} m`,
    );
  },
);

Then(
  "the view's turn rate changes by less than {int}° per second per second",
  function (this: RidrsWorld, most: number) {
    const s = scenario(this);
    const dt = 1 / s.fps;
    const turn = (a: Frame, b: Frame) =>
      Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
    let worst = 0;
    let at = 0;
    for (let i = 2; i < s.frames.length; i += 1) {
      const [a, b, c] = [s.frames[i - 2], s.frames[i - 1], s.frames[i]] as [Frame, Frame, Frame];
      const change = (Math.abs(turn(b, c) - turn(a, b)) / dt / dt) * (180 / Math.PI);
      if (change > worst) {
        worst = change;
        at = c.distance;
      }
    }
    assert.ok(
      worst < most,
      `the turn rate changes by ${worst.toFixed(1)}°/s² at ${at.toFixed(1)} m`,
    );
  },
);

Then(
  'where both reach, their cross sections lie at the same distances of the route and within {int} mm of each other',
  function (this: RidrsWorld, most: number) {
    const s = scenario(this);
    const [first, second] = s.windows as [Section[], Section[]];
    const from = Math.max(first[0]?.distance ?? 0, second[0]?.distance ?? 0);
    const to = Math.min(first.at(-1)?.distance ?? 0, second.at(-1)?.distance ?? 0);
    const within = (all: Section[]) =>
      all.filter(({ distance }) => distance >= from && distance <= to);
    const a = within(first);
    const b = within(second);
    assert.deepEqual(
      b.map(({ distance }) => distance),
      a.map(({ distance }) => distance),
      'the cross sections lie at other distances',
    );
    for (let i = 0; i < a.length; i += 1) {
      const p = (a[i] as Section).centre;
      const q = (b[i] as Section).centre;
      const apart = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 1000;
      assert.ok(
        apart <= most,
        `the cross sections at ${(a[i] as Section).distance} m lie ${apart.toFixed(2)} mm apart`,
      );
    }
  },
);

Then(
  'after the first frame no frame builds more than {int} m of road',
  function (this: RidrsWorld, most: number) {
    const s = scenario(this);
    const worst = Math.max(...s.frames.slice(1).map(({ built }) => built));
    assert.ok(worst <= most, `a frame built ${worst.toFixed(0)} m of road`);
  },
);

Then(
  'every frame has the road from {int} m behind the rider to {int} m ahead, as far as the route goes',
  function (this: RidrsWorld, behind: number, ahead: number) {
    const s = scenario(this);
    for (const frame of s.frames) {
      assert.ok(
        frame.from <= Math.max(0, frame.distance - behind) + 1e-6 &&
          frame.to >= Math.min(s.track.length, frame.distance + ahead) - 1e-6,
        `at ${frame.distance.toFixed(1)} m the road reaches from ${frame.from.toFixed(1)} m to ${frame.to.toFixed(1)} m`,
      );
    }
  },
);

Then(
  'from frame to frame the plain moves by less than {float} m',
  function (this: RidrsWorld, most: number) {
    const s = scenario(this);
    let worst = 0;
    let at = 0;
    for (let i = 1; i < s.frames.length; i += 1) {
      const step = Math.abs((s.frames[i] as Frame).plain - (s.frames[i - 1] as Frame).plain);
      if (step > worst) {
        worst = step;
        at = (s.frames[i] as Frame).distance;
      }
    }
    assert.ok(worst < most, `the plain moves by ${worst.toFixed(3)} m at ${at.toFixed(1)} m`);
  },
);

/** m right of the road's centre, at a cross section, of a point (negative: left of it). */
function rightOf(section: Section, p: readonly [number, number, number]): number {
  return (
    (p[0] - section.centre[0]) * section.right[0] + (p[2] - section.centre[2]) * section.right[2]
  );
}

Then(
  "on the straights and in the curve the eye stays {float} to {float} m from the road's right edge",
  function (this: RidrsWorld, least: number, most: number) {
    const s = scenario(this);
    for (const frame of s.frames) {
      const edge = ROAD.width / 2 - rightOf(sectionAt(s.track, START, frame.distance), frame.eye);
      assert.ok(
        edge >= least && edge <= most,
        `at ${frame.distance.toFixed(1)} m the eye is ${edge.toFixed(2)} m from the right edge`,
      );
    }
  },
);

Then(
  'the view looks ahead along the right side of the road, not across it',
  function (this: RidrsWorld) {
    const s = scenario(this);
    for (const frame of s.frames) {
      // The point the camera looks at lies right of the centre of the road ahead, where the eye rides.
      const ahead = sectionAt(s.track, START, Math.min(s.track.length, frame.distance + 42.5));
      const side = rightOf(ahead, frame.target);
      assert.ok(
        side > 1 && side < ROAD.width / 2,
        `at ${frame.distance.toFixed(1)} m the view looks ${side.toFixed(2)} m right of the centre ahead`,
      );
    }
  },
);
