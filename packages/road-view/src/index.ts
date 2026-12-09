// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * `@ridrs/road-view`: a route drawn as a simple road in 3D (plans/routen-mit-videos.md, section 6,
 * way A): a band of asphalt with its lines along the route's track, at the track's elevations,
 * ground beside it, km posts, a sky and fog, seen from 1.6 m above the road. It gets only the
 * track and the distance to show; it never steers the ride. The geometry is pure; `createRoadView`
 * draws it with WebGL 2 and gives nothing where there is none.
 */
export * from './geometry.ts';
export * from './line.ts';
export * from './renderer.ts';
export * from './terrain.ts';
export * from './terrain-lod.ts';
