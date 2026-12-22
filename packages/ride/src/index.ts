// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * `@ridrs/ride`: the `.ride` package of a video route (ADR 0094), an Incyclist package. Reads and
 * writes its control file, finds its picture and tells whether a ZIP's entries make one; finds the
 * control file of a route's folder and moves a route of the unified format to one; reads where
 * its GPX track runs; the video time of its track (ADR 0062). Headless: no
 * clock, and no I/O but through the `storage.media` it is given.
 */
export * from './climbs.ts';
export * from './continuous.ts';
export * from './control.ts';
export * from './folder.ts';
export * from './junctions.ts';
export * from './package.ts';
export * from './plausible-track.ts';
export * from './refined-video.ts';
export * from './refinement.ts';
export * from './route-estimate.ts';
export * from './route-offers.ts';
export * from './route-stretches.ts';
export * from './route-track.ts';
export * from './route-video.ts';
export * from './track.ts';
export * from './video-time.ts';
export * from './world-publisher.ts';
