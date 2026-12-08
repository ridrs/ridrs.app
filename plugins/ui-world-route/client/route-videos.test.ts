// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildTrack, projectVideoOnRoute } from '@ridrs/ride';
import { describe, expect, it } from 'vitest';
import {
  nextVideoIn,
  type PlacedVideo,
  parseStretches,
  type RouteStretch,
  shownAt,
  videoOfferOf,
  videosToOpen,
} from './route-videos.ts';

const segments = (list: readonly object[]) =>
  JSON.stringify({ format: 'ridrs-route-segments', version: 1, route: 'video-source-scenic/track-1', segments: list });

const route = buildTrack(
  Array.from({ length: 11 }, (_, i) => ({ latitude: 46.5 + (i * 1000) / 111_195, longitude: 10, elevation: 1000, time: 0 })),
);

/** A video placed straight along its stretch: enough for which one shows where. */
const placed = (stretch: RouteStretch): PlacedVideo => ({
  stretch,
  video: { id: stretch.offer, title: '', videoUrl: '', gpxUrl: '', framerate: 25, startFrame: 1, refined: [] },
  onRoute: projectVideoOnRoute(route, [], stretch),
});

const first = placed({ from: 1000, to: 2500, videoFrom: 30, videoTo: 330, offer: 'video-source-scenic/a' });
const second = placed({ from: 2500, to: 4000, videoFrom: 0, videoTo: 300, offer: 'video-source-scenic/b' });
const far = placed({ from: 9000, to: 10_000, videoFrom: 0, videoTo: 200, offer: 'video-source-scenic/c' });

describe('the stretches of a route', () => {
  it('names a video by the route source’s offer', () => {
    expect(videoOfferOf('video-source-scenic/track-2', 'd7Wd9-VOhpE')).toBe('video-source-scenic/d7Wd9-VOhpE');
  });

  it('keeps the stretches with a video and its seconds, in the order of the route', () => {
    const text = segments([
      { from_m: 2500, to_m: 3000, video: null },
      { from_m: 1000, to_m: 2500, video: 'vg-col-de-pennes', t_from_s: 30, t_to_s: 330 },
      { from_m: 0, to_m: 1000, video: 'no-seconds' },
      { from_m: 3000, to_m: 3500, video: 'backwards', t_from_s: 30, t_to_s: 10 },
    ]);
    expect(parseStretches('video-source-scenic/track-1', text)).toEqual([
      { from: 1000, to: 2500, videoFrom: 30, videoTo: 330, offer: 'video-source-scenic/vg-col-de-pennes' },
    ]);
  });

  it('has none in a file of another format', () => {
    expect(parseStretches('x/y', JSON.stringify({ format: 'other', segments: [] }))).toEqual([]);
  });
});

describe('what the route world shows', () => {
  it('shows the video of the stretch, at its second there, and the road elsewhere', () => {
    expect(shownAt([first, second], 500)).toEqual({ showing: 'road' });
    const shown = shownAt([first, second], 1750);
    expect(shown.showing === 'video' && shown.placed).toBe(first);
    expect(shown.showing === 'video' && shown.time).toBeCloseTo(180, 0);
    const next = shownAt([first, second], 2500);
    expect(next.showing === 'video' && next.placed).toBe(second);
  });

  it('says how far the next video is, within 5 km', () => {
    expect(nextVideoIn([first, second, far], 400)).toBe(600);
    expect(nextVideoIn([first, second, far], 1500)).toBe(1000);
    expect(nextVideoIn([far], 3000)).toBeUndefined();
  });

  it('opens the video there and those 2 km or 90 s ahead', () => {
    expect(videosToOpen([first, second, far], 0, 5)).toEqual([first]);
    expect(videosToOpen([first, second, far], 1750, 5)).toEqual([first, second]);
    // At 25 m/s, 90 s reach 2250 m.
    expect(videosToOpen([first, second, far], 6800, 25)).toEqual([far]);
    expect(videosToOpen([first, second, far], 3000, 5)).toEqual([second]);
  });
});
