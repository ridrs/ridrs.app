// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildTrack, projectVideoOnRoute } from '@ridrs/ride';
import { describe, expect, it } from 'vitest';
import {
  alignStretches,
  describeMeasures,
  nextVideoIn,
  type PlacedVideo,
  parseStretches,
  type RouteStretch,
  shownAt,
  VideoMeasure,
  videoEndsIn,
  videoOfferOf,
  videosToOpen,
  windowsOf,
} from './route-videos.ts';

const segments = (list: readonly object[]) =>
  JSON.stringify({
    format: 'ridrs-route-segments',
    version: 1,
    route: 'video-source-scenic/track-1',
    segments: list,
  });

const route = buildTrack(
  Array.from({ length: 11 }, (_, i) => ({
    latitude: 46.5 + (i * 1000) / 111_195,
    longitude: 10,
    elevation: 1000,
    time: 0,
  })),
);

/** A video placed straight along its stretch: enough for which one shows where. */
const placed = (stretch: RouteStretch): PlacedVideo => ({
  stretch,
  video: {
    id: stretch.offer,
    title: '',
    videoUrl: '',
    gpxUrl: '',
    framerate: 25,
    startFrame: 1,
    refined: [],
  },
  onRoute: projectVideoOnRoute(route, [], stretch),
});

const first = placed({
  from: 1000,
  to: 2500,
  videoFrom: 30,
  videoTo: 330,
  offer: 'video-source-scenic/a',
});
const second = placed({
  from: 2500,
  to: 4000,
  videoFrom: 0,
  videoTo: 300,
  offer: 'video-source-scenic/b',
});
const far = placed({
  from: 9000,
  to: 10_000,
  videoFrom: 0,
  videoTo: 200,
  offer: 'video-source-scenic/c',
});
const all = windowsOf([first, second, far]);

describe('the stretches of a route', () => {
  it('names a video by the route source’s offer', () => {
    expect(videoOfferOf('video-source-scenic/track-2', 'd7Wd9-VOhpE')).toBe(
      'video-source-scenic/d7Wd9-VOhpE',
    );
  });

  it('keeps the stretches with a video and its seconds, in the order of the route', () => {
    const text = segments([
      { from_m: 2500, to_m: 3000, video: null },
      { from_m: 1000, to_m: 2500, video: 'vg-col-de-pennes', t_from_s: 30, t_to_s: 330 },
      { from_m: 0, to_m: 1000, video: 'no-seconds' },
      { from_m: 3000, to_m: 3500, video: 'backwards', t_from_s: 30, t_to_s: 10 },
    ]);
    expect(parseStretches('video-source-scenic/track-1', text)).toEqual([
      {
        from: 1000,
        to: 2500,
        videoFrom: 30,
        videoTo: 330,
        offer: 'video-source-scenic/vg-col-de-pennes',
      },
    ]);
  });

  it('places the ends of a stretch where its points lie on the route', () => {
    // The source's metres are 2 % short: its points say where the stretch really lies.
    const text = segments([
      { from_m: 0, to_m: 980, video: null, at: [10, 46.5] },
      {
        from_m: 980,
        to_m: 2450,
        video: 'v',
        t_from_s: 30,
        t_to_s: 330,
        at: [10, 46.5 + 1000 / 111_195],
      },
      { from_m: 2450, to_m: 9800, video: null, at: [10, 46.5 + 2500 / 111_195] },
    ]);
    const [stretch] = alignStretches(route, parseStretches('x/track', text));
    expect(stretch?.from).toBeCloseTo(1000, 0);
    expect(stretch?.to).toBeCloseTo(2500, 0);
  });

  it('keeps the metres where a point is not on the route', () => {
    const text = segments([
      { from_m: 1000, to_m: 2500, video: 'v', t_from_s: 30, t_to_s: 330, at: [10.1, 46.51] },
    ]);
    expect(alignStretches(route, parseStretches('x/track', text))[0]?.from).toBe(1000);
  });

  it('has none in a file of another format', () => {
    expect(parseStretches('x/y', JSON.stringify({ format: 'other', segments: [] }))).toEqual([]);
  });
});

describe('what the route world shows', () => {
  it('shows the video of the stretch, at its second there, and the road elsewhere', () => {
    expect(shownAt(all, 500)).toEqual({ showing: 'road' });
    const shown = shownAt(all, 1750);
    expect(shown.showing === 'video' && shown.window.placed).toBe(first);
    expect(shown.showing === 'video' && shown.time).toBeCloseTo(180, 0);
    const next = shownAt(all, 2500);
    expect(next.showing === 'video' && next.window.placed).toBe(second);
  });

  it('says how far the next video is, within 5 km', () => {
    expect(nextVideoIn(all, 400)).toBe(600);
    expect(nextVideoIn(all, 1500)).toBe(1000);
    expect(nextVideoIn(windowsOf([far]), 3000)).toBeUndefined();
  });

  it('says that the video ends within 200 m of the road, not where the next one follows', () => {
    expect(videoEndsIn(all, 2400)).toBeUndefined();
    expect(videoEndsIn(all, 3700)).toBeUndefined();
    expect(videoEndsIn(all, 3850)).toBe(150);
    expect(videoEndsIn(all, 4500)).toBeUndefined();
  });

  it('opens the piece there and those 2 km or 90 s ahead', () => {
    const [one, two, three] = all;
    expect(videosToOpen(all, 0, 5)).toEqual([one]);
    expect(videosToOpen(all, 1750, 5)).toEqual([one, two]);
    // At 25 m/s, 90 s reach 2250 m.
    expect(videosToOpen(all, 6800, 25)).toEqual([three]);
    expect(videosToOpen(all, 3000, 5)).toEqual([two]);
    expect(videosToOpen(all, 4000, 5, 9000)).toEqual([three]);
  });
});

describe('what a ride showed of its videos', () => {
  it('measures the road between the videos, and how long a video took to be seen', () => {
    const measure = new VideoMeasure();
    // Road to 1000 m, the video waited for 600 ms, seen to 2500 m, road to 3000 m.
    measure.frame(0, 0, undefined, false);
    measure.frame(1000, 100_000, 'a', false);
    measure.frame(1003, 100_600, 'a', true);
    measure.frame(2500, 400_000, 'a', true);
    measure.frame(2500, 400_100, undefined, false);
    measure.frame(3000, 500_000, undefined, false);
    const measures = measure.measures();
    expect(measures).toEqual({
      videoMetres: 1497,
      roadMetres: 1503,
      gaps: [1000, 500],
      switches: [600],
      missed: 0,
    });
    expect(describeMeasures('x/track', measures)).toBe(
      'Route "x/track": video on 50 % of 3.0 km; 2 gaps of the road (longest 1.0 km); a video seen 0.6 s after its stretch began (median, longest 0.6 s); 0 not seen',
    );
  });

  it('counts a piece ridden through without its picture', () => {
    const measure = new VideoMeasure();
    measure.frame(1000, 0, 'a', false);
    measure.frame(1500, 60_000, 'b', false);
    measure.frame(2000, 120_000, undefined, false);
    expect(measure.measures().missed).toBe(2);
  });

  it('says nothing of a ride without videos', () => {
    const measure = new VideoMeasure();
    measure.frame(0, 0, undefined, false);
    measure.frame(500, 1000, undefined, false);
    expect(describeMeasures('x/track', measure.measures())).toBeUndefined();
  });
});
