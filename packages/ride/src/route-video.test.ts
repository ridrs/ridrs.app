// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { buildTrack } from './route-track.ts';
import {
  projectOnRoute,
  projectVideoOnRoute,
  routeVideoTimeAt,
  type VideoPoint,
} from './route-video.ts';

/** m of latitude per degree, as the haversine of the route's track has it. */
const PER_DEGREE = 111_195;

/** A route 3 km due north from 46.5° N, 10° E, a point every 10 m. */
const route = buildTrack(
  Array.from({ length: 301 }, (_, i) => ({
    latitude: 46.5 + (i * 10) / PER_DEGREE,
    longitude: 10,
    elevation: 1000,
    time: 0,
  })),
);

/** A video's track along the route from `start` m at `speed` m/s, a point a second, `east` m beside it. */
const filmed = (start: number, speed: number, seconds: number, east = 0): VideoPoint[] =>
  Array.from({ length: seconds + 1 }, (_, t) => ({
    latitude: 46.5 + (start + speed * t) / PER_DEGREE,
    longitude: 10 + east / (PER_DEGREE * Math.cos((46.5 * Math.PI) / 180)),
    time: t,
  }));

const stretch = { from: 1000, to: 2500, videoFrom: 30, videoTo: 330 };

describe('projectOnRoute', () => {
  it('finds the distance along the route and how far beside it a point lies', () => {
    const [point] = filmed(1234, 0, 0, 12);
    const found = projectOnRoute(route, point ?? { latitude: 0, longitude: 0 }, 1000, 1500);
    expect(found?.distance).toBeCloseTo(1234, 0);
    expect(found?.off).toBeCloseTo(12, 0);
  });

  it('looks only within its window', () => {
    const [point] = filmed(1234, 0, 0);
    expect(
      projectOnRoute(route, point ?? { latitude: 0, longitude: 0 }, 1500, 2000)?.distance,
    ).toBe(1500);
  });
});

describe('projectVideoOnRoute', () => {
  it('maps each second of the video onto the metre of the route it shows', () => {
    const video = projectVideoOnRoute(route, filmed(850, 5, 360), stretch);
    expect(video.by).toBe('projection');
    expect(routeVideoTimeAt(video, 1000)).toBeCloseTo(30, 0);
    expect(routeVideoTimeAt(video, 1750)).toBeCloseTo(180, 1);
    expect(routeVideoTimeAt(video, 2400)).toBeCloseTo(310, 0);
  });

  it('holds within the stretch’s seconds before and beyond it', () => {
    const video = projectVideoOnRoute(route, filmed(850, 5, 360), stretch);
    expect(routeVideoTimeAt(video, 0)).toBe(30);
    expect(routeVideoTimeAt(video, 3000)).toBe(330);
  });

  it('follows a camera that stops: the time where it stood is passed over', () => {
    // 100 s at 5 m/s, 60 s standing at 1500 m, then on.
    const points: VideoPoint[] = filmed(1000, 5, 400).map((point, t) => {
      const metres = 1000 + 5 * Math.min(t, 100) + 5 * Math.max(0, t - 160);
      return { ...point, latitude: 46.5 + metres / PER_DEGREE, time: t + 30 };
    });
    const video = projectVideoOnRoute(route, points, { ...stretch, videoTo: 430 });
    expect(routeVideoTimeAt(video, 1250)).toBeCloseTo(80, 0);
    expect(routeVideoTimeAt(video, 1750)).toBeCloseTo(240, 0);
  });

  it('leaves out points far beside the route and points behind the last', () => {
    const points = filmed(850, 5, 360).map((point, t) =>
      // A GPS spike 200 m east at 100 s, and one that jumps back 300 m at 200 s.
      t === 100
        ? {
            ...point,
            longitude: point.longitude + 200 / (PER_DEGREE * Math.cos((46.5 * Math.PI) / 180)),
          }
        : t === 200
          ? { ...point, latitude: point.latitude - 300 / PER_DEGREE }
          : point,
    );
    const video = projectVideoOnRoute(route, points, stretch);
    expect(routeVideoTimeAt(video, 1350)).toBeCloseTo(100, 0);
    expect(routeVideoTimeAt(video, 1850)).toBeCloseTo(200, 0);
  });

  it('runs straight over its stretch where the video’s track is not on the route', () => {
    const video = projectVideoOnRoute(route, filmed(850, 5, 360, 500), stretch);
    expect(video.by).toBe('straight');
    expect(routeVideoTimeAt(video, 1750)).toBeCloseTo(180, 0);
  });
});
