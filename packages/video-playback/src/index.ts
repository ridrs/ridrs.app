// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The playback of a downloaded video route (ADRs 0061, 0101, 0143), moved out of the video world
 * so that the route world plays the videos along a route with it too (ADR 0155): a video read far
 * ahead in a worker of its own, its samples, a frame player for the render clock with a WebCodecs
 * decoder, the reading of a downloaded package, and the feed and timetable of the native layer
 * (ADRs 0144, 0158), and the fragment indexes of fragmented MP4s (ADR 0161). The worker's module (`video-worker.ts`) is not
 * exported: `openRouteVideo` starts it.
 */
export * from './decoder.ts';
export * from './fragment-index.ts';
export * from './frame-player.ts';
export * from './library.ts';
export * from './native-feed.ts';
export * from './open-read-ahead.ts';
export * from './open-video.ts';
export * from './read-ahead.ts';
export * from './timetable.ts';
export * from './video-channel.ts';
export * from './video-index.ts';
export * from './video-output.ts';
export * from './video-source.ts';
