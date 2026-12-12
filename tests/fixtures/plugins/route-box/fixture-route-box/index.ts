// SPDX-License-Identifier: AGPL-3.0-or-later

import { definePlugin, type RouteOffer, routeOfferState } from '@ridrs/contracts';

/** A file of the ride package as a `data:` URL: the box fetches it like a stored one. */
const file = (type: string, text: string) =>
  `data:${type};base64,${Buffer.from(text).toString('base64')}`;

/** Five points due north and then east, about 1.2 km: a track the map can draw. */
const POINTS = [
  [46.0, 7.0],
  [46.002, 7.0],
  [46.004, 7.0],
  [46.006, 7.0],
  [46.008, 7.003],
] as const;

/** An out-and-back track that returns along the same road, with a slight GPS offset on the return. */
const OUT_AND_BACK_POINTS = [
  [46.0, 7.0],
  [46.002, 7.0],
  [46.004, 7.0],
  [46.00201, 7.0],
  [46.0, 7.0],
] as const;

/**
 * A track due north with a cut of the video after 445 m: the next point lies 1.78 km further on,
 * a second later. The rider's odometer does not count the cut; the track's own distance does.
 */
const CUT_POINTS = [
  [46.0, 7.0],
  [46.002, 7.0],
  [46.004, 7.0],
  [46.02, 7.0],
  [46.022, 7.0],
  [46.024, 7.0],
] as const;

const gpxOf = (
  name: string,
  points: readonly (readonly [number, number])[],
  elevations?: readonly number[],
) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ridrs fixture" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>${name}</name><trkseg>
${points.map(([lat, lon], i) => `    <trkpt lat="${lat}" lon="${lon}"><ele>${elevations?.[i] ?? 100 + i * 10}</ele><time>2026-01-01T00:${String(i).padStart(2, '0')}:00Z</time></trkpt>`).join('\n')}
  </trkseg></trk>
</gpx>`;

const controlOf = (title: string) => `<?xml version="1.0" encoding="UTF-8"?>
<gpx-import>
  <title>${title}</title>
  <video-file-path>video.mp4</video-file-path>
  <gpx-file-path>track.gpx</gpx-file-path>
  <framerate>30</framerate>
</gpx-import>`;

const offer: RouteOffer = {
  id: 'fixture-route-box/hill',
  kind: 'video',
  title: 'Hill',
  distance: 1200,
  ascent: 40,
  sparkline: [100, 105, 112, 120, 131, 140],
  tags: {},
  availability: {
    state: 'ready',
    files: {
      'hill/hill.xml': file('application/xml', controlOf('Hill')),
      'hill/video.mp4': 'data:video/mp4;base64,',
      'hill/track.gpx': file('application/gpx+xml', gpxOf('Hill', POINTS)),
    },
  },
  world: { landscape: 'fixture-route-box/landscape', route: 'hill' },
};

const outAndBackOffer: RouteOffer = {
  id: 'fixture-route-box/out-and-back',
  kind: 'video',
  title: 'Out and back',
  distance: 890,
  ascent: 40,
  sparkline: [100, 110, 120, 110, 100],
  tags: {},
  availability: {
    state: 'ready',
    files: {
      'out-and-back/out-and-back.xml': file('application/xml', controlOf('Out and back')),
      'out-and-back/video.mp4': 'data:video/mp4;base64,',
      'out-and-back/track.gpx': file(
        'application/gpx+xml',
        gpxOf('Out and back', OUT_AND_BACK_POINTS),
      ),
    },
  },
  world: { landscape: 'fixture-route-box/landscape', route: 'out-and-back' },
};

const cutOffer: RouteOffer = {
  id: 'fixture-route-box/cut',
  kind: 'video',
  title: 'Cut',
  distance: 2669,
  ascent: 50,
  sparkline: [100, 110, 120, 130, 140, 150],
  tags: {},
  availability: {
    state: 'ready',
    files: {
      'cut/cut.xml': file('application/xml', controlOf('Cut')),
      'cut/video.mp4': 'data:video/mp4;base64,',
      'cut/track.gpx': file('application/gpx+xml', gpxOf('Cut', CUT_POINTS)),
    },
  },
  world: { landscape: 'fixture-route-box/landscape', route: 'cut' },
};

const flatOffer: RouteOffer = {
  id: 'fixture-route-box/flat',
  kind: 'video',
  title: 'Flat Valley',
  distance: 1200,
  ascent: 0,
  sparkline: [100, 100, 100, 100, 100],
  tags: {},
  availability: {
    state: 'ready',
    files: {
      'flat/flat.xml': file('application/xml', controlOf('Flat Valley')),
      'flat/video.mp4': 'data:video/mp4;base64,',
      'flat/track.gpx': file(
        'application/gpx+xml',
        gpxOf('Flat Valley', POINTS, [100, 100, 100, 100, 100]),
      ),
    },
  },
  world: { landscape: 'fixture-route-box/landscape', route: 'flat' },
};

/** 16 points north ~100 m apart (1500 m): flat to 200 m, climb 100->180 m to 1000 m, descent to 130 m. */
const PASS_POINTS = Array.from({ length: 16 }, (_, i) => [46.0 + i * 0.0009, 7.0] as const);
const PASS_ELEVATIONS = [
  100, 100, 100, 110, 120, 130, 140, 150, 160, 170, 180, 170, 160, 150, 140, 130,
] as const;

const passOffer: RouteOffer = {
  id: 'fixture-route-box/pass',
  kind: 'video',
  title: 'Verdon Gorge Drive | Route des Crêtes · Verdon to Castellane',
  distance: 1500,
  ascent: 80,
  sparkline: [...PASS_ELEVATIONS],
  climbs: [
    {
      category: '2',
      start: 200,
      end: 1000,
      gain: 80,
      grade: 10,
      summit: 180,
      name: 'Route des Crêtes',
    },
  ],
  tags: {},
  availability: {
    state: 'ready',
    files: {
      'pass/pass.xml': file('application/xml', controlOf('Route des Crêtes')),
      'pass/video.mp4': 'data:video/mp4;base64,',
      'pass/track.gpx': file(
        'application/gpx+xml',
        gpxOf('Route des Crêtes', PASS_POINTS, PASS_ELEVATIONS),
      ),
    },
  },
  world: { landscape: 'fixture-route-box/landscape', route: 'pass' },
};

/** A downloaded GPX route (ADR 0153): no control file, its line in `route.gpx`. */
const gpxRouteOffer: RouteOffer = {
  id: 'fixture-route-box/gpx',
  kind: 'route',
  title: 'Scenic',
  distance: 1200,
  ascent: 40,
  sparkline: [100, 105, 112, 120, 131, 140],
  tags: {},
  availability: {
    state: 'ready',
    files: { 'route.gpx': file('application/gpx+xml', gpxOf('Scenic', POINTS)) },
  },
  world: { landscape: 'fixture-route-box/landscape', route: 'gpx' },
};

/** Another video route on the device that leaves `hill` to the west at 46.004, 7.0 (~618 m). */
const BRANCH_POINTS = [
  [46.004, 7.0],
  [46.004, 6.996],
  [46.004, 6.992],
] as const;

const branchOffer: RouteOffer = {
  id: 'fixture-route-box/branch',
  kind: 'video',
  title: 'Valley Branch',
  distance: 618,
  ascent: 10,
  sparkline: [120, 125, 130],
  tags: {},
  availability: {
    state: 'ready',
    files: {
      'branch/branch.xml': file('application/xml', controlOf('Valley Branch')),
      'branch/video.mp4': 'data:video/mp4;base64,',
      'branch/track.gpx': file('application/gpx+xml', gpxOf('Valley Branch', BRANCH_POINTS)),
    },
  },
  world: { landscape: 'fixture-route-box/landscape', route: 'branch' },
};

/** A catalog video offer not yet downloaded onto the device: has no local track to draw. */
const undownloadedOffer: RouteOffer = {
  id: 'fixture-route-box/undownloaded',
  kind: 'video',
  title: 'Remote Pass',
  distance: 2000,
  ascent: 120,
  sparkline: [100, 160, 220],
  tags: {},
  availability: { state: 'fetchable', size: 100_000 },
  world: { landscape: 'fixture-route-box/landscape', route: 'undownloaded' },
};

/** A downloaded video published only for GPX routes (ADR 0176): no standalone video route. */
const routeOnlyVideoOffer: RouteOffer = {
  id: 'fixture-route-box/route-only',
  kind: 'video',
  title: 'Route Only Snippet',
  distance: 618,
  ascent: 10,
  onlyInRoutes: true,
  tags: {},
  availability: {
    state: 'ready',
    files: {
      'only/only.xml': file('application/xml', controlOf('Route Only Snippet')),
      'only/video.mp4': 'data:video/mp4;base64,',
      'only/track.gpx': file('application/gpx+xml', gpxOf('Route Only Snippet', BRANCH_POINTS)),
    },
  },
  world: { landscape: 'fixture-route-box/landscape', route: 'route-only' },
};

/** Downloaded routes with tracks and elevations, for the route box scenarios. */
export default definePlugin({
  start(ctx) {
    ctx.state.set(routeOfferState, offer.id, offer);
    ctx.state.set(routeOfferState, outAndBackOffer.id, outAndBackOffer);
    ctx.state.set(routeOfferState, cutOffer.id, cutOffer);
    ctx.state.set(routeOfferState, flatOffer.id, flatOffer);
    ctx.state.set(routeOfferState, passOffer.id, passOffer);
    ctx.state.set(routeOfferState, gpxRouteOffer.id, gpxRouteOffer);
    ctx.state.set(routeOfferState, branchOffer.id, branchOffer);
    ctx.state.set(routeOfferState, undownloadedOffer.id, undownloadedOffer);
    ctx.state.set(routeOfferState, routeOnlyVideoOffer.id, routeOnlyVideoOffer);
  },
});
