// SPDX-License-Identifier: AGPL-3.0-or-later

export * from './classes.ts';
/**
 * `@ridrs/same-view`: the road view compared with a route's videos (brief 21, ADR 0165). The
 * skyline of a picture of classes, and a video's lens found from its frames' skylines against the
 * road view's. Pure and headless; the tool `apps/same-view` renders and reads the pictures.
 */
export * from './fit.ts';
export * from './skyline.ts';
