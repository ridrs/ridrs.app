// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  alignStretches,
  buildTrack,
  parseRouteLine,
  parseStretches,
  plausibleTrack,
  projectVideoOnRoute,
  routeVideoTimeAt,
  type Track,
  type VideoOnRoute,
} from '@ridrs/ride';
import {
  createRoadView,
  type Lens,
  lineOf,
  loadAround,
  type RoadView,
  Terrain,
} from '@ridrs/road-view';
import { loadDownloadedRoute, parseGpx } from '@ridrs/video-playback';

/**
 * The page the same-view tool drives (ADR 0165): it reads a route as the route world does, places
 * a video on it as the route world does (ADR 0155, ADR 0157), and draws the road view through a
 * lens, in colour or in classes. The tool calls `window.sameView` through Playwright.
 */

interface Opened {
  track: Track;
  terrain: Terrain | undefined;
  segments: string;
  route: string;
}

let opened: Opened | undefined;
const videos = new Map<string, VideoOnRoute>();
const views = new Map<string, { canvas: HTMLCanvasElement; view: RoadView }>();

const text = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
};

function viewFor(width: number, height: number): { canvas: HTMLCanvasElement; view: RoadView } {
  const key = `${width}x${height}`;
  const found = views.get(key);
  if (found) return found;
  if (!opened) throw new Error('no route is open');
  const canvas = document.createElement('canvas');
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  document.body.append(canvas);
  const view = createRoadView(canvas, opened.track, opened.terrain);
  if (!view) throw new Error('this browser draws no WebGL 2');
  const made = { canvas, view };
  views.set(key, made);
  return made;
}

const sameView = {
  /** Opens a route: its GPX, its terrain where it has one, and its `segments.json`. */
  async open(route: { id: string; gpx: string; terrain?: string; segments: string }) {
    const track = buildTrack(parseRouteLine(await text(route.gpx)).points);
    const terrain = route.terrain ? await Terrain.open(route.terrain) : undefined;
    opened = { track, terrain, segments: await text(route.segments), route: route.id };
    views.clear();
    const first = track.points[0];
    if (!first) throw new Error('the route has no points');
    const origin = {
      latitude: first.latitude,
      longitude: first.longitude,
      elevation: first.elevation,
    };
    return { length: track.length, origin, credits: terrain?.credits ?? [] };
  },

  /** Places a video on the route as the route world does; its files' names and URLs. */
  async place(video: { id: string; files: Record<string, string> }) {
    if (!opened) throw new Error('no route is open');
    const stretches = alignStretches(opened.track, parseStretches(opened.route, opened.segments));
    const stretch = stretches.find((s) => s.offer.endsWith(video.id));
    if (!stretch) throw new Error(`the route has no stretch of the video ${video.id}`);
    const loaded = await loadDownloadedRoute(video.id, video.files);
    const { track: filmed } = plausibleTrack(parseGpx(await text(loaded.gpxUrl)));
    const offset = (loaded.startFrame - 1) / loaded.framerate;
    const points = filmed.points.map((point) => ({ ...point, time: point.time + offset }));
    const onRoute = projectVideoOnRoute(opened.track, points, stretch);
    videos.set(video.id, onRoute);
    return {
      from: stretch.from,
      to: stretch.to,
      by: onRoute.by,
      pieces: onRoute.pieces.map((p) => [p.from, p.to]),
    };
  },

  /** s of the video that shows `distance` m of the route; null where it shows the road. */
  timeAt(video: string, distance: number): number | null {
    const onRoute = videos.get(video);
    if (!onRoute) throw new Error(`the video ${video} is not placed`);
    return routeVideoTimeAt(onRoute, distance) ?? null;
  },

  /**
   * The road view at `distance` through `lens`, `width` × `height` px, all its terrain there
   * loaded and built: a PNG's data URL in colour, or the class colours' raw RGBA as base64.
   */
  async render(job: {
    distance: number;
    lens: Lens;
    width: number;
    height: number;
    classes: boolean;
  }) {
    if (!opened) throw new Error('no route is open');
    const { canvas, view } = viewFor(job.width, job.height);
    if (opened.terrain) await loadAround(opened.terrain, lineOf(opened.track).at(job.distance));
    const options = {
      lens: job.lens,
      classes: job.classes,
      terrainBudget: Number.POSITIVE_INFINITY,
    };
    // Built until no piece is left to build: one picture, all of its terrain.
    for (let i = 0; i < 8 && view.draw(job.distance, options).built > 0; i += 1);
    view.draw(job.distance, options);
    if (!job.classes) return canvas.toDataURL('image/png');
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
    const pixels = new Uint8Array(job.width * job.height * 4);
    gl.readPixels(0, 0, job.width, job.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let binary = '';
    for (let i = 0; i < pixels.length; i += 0x8000) {
      binary += String.fromCharCode(...pixels.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  },
};

declare global {
  interface Window {
    sameView: typeof sameView;
  }
}
window.sameView = sameView;
