// SPDX-License-Identifier: AGPL-3.0-or-later

import { VIEW_CLASSES, type ViewClass } from '@ridrs/road-view';

/**
 * The classes of a segmented video frame, in the order of their indices, as video2gpx's
 * `rsm.world.segment` writes them (ADR 0165): `distant` is ADE's mountain and hill.
 */
export const FRAME_CLASSES = [
  'sky',
  'distant',
  'rock',
  'forest',
  'grass',
  'terrain',
  'building',
  'road',
  'water',
  'barrier',
  'pole_sign',
  'transient',
  'other',
] as const;
export type FrameClass = (typeof FRAME_CLASSES)[number];

/**
 * The view class a frame's class is scored as (ADR 0168, brief 21 W7); none for what the view
 * does not draw yet (water, barriers, poles and signs, cars and people).
 */
export const VIEW_CLASS_OF: Readonly<Partial<Record<FrameClass, ViewClass>>> = Object.freeze({
  sky: 'sky',
  distant: 'terrain',
  rock: 'terrain',
  grass: 'terrain',
  terrain: 'terrain',
  forest: 'tree',
  building: 'building',
  road: 'road',
});

/**
 * Per view class, the overlap (intersection over union) of where a segmented frame and the view
 * in classes show it, both pictures of class indices of the same size (frame: FRAME_CLASSES,
 * view: VIEW_CLASSES). Pixels of frame classes the view does not draw count for neither; a class
 * neither picture shows has no overlap.
 */
export function classOverlap(
  frame: Uint8Array,
  view: Uint8Array,
): Partial<Record<ViewClass, number>> {
  if (frame.length !== view.length) throw new Error('the frame and the view differ in size');
  const index = FRAME_CLASSES.map((c) => {
    const v = VIEW_CLASS_OF[c];
    return v === undefined ? -1 : VIEW_CLASSES.indexOf(v);
  });
  const both = new Float64Array(VIEW_CLASSES.length);
  const either = new Float64Array(VIEW_CLASSES.length);
  for (let i = 0; i < frame.length; i += 1) {
    const f = index[frame[i] as number] ?? -1;
    if (f < 0) continue;
    const v = view[i] as number;
    if (f === v) {
      both[f] = (both[f] as number) + 1;
      either[f] = (either[f] as number) + 1;
    } else {
      either[f] = (either[f] as number) + 1;
      if (v < VIEW_CLASSES.length) either[v] = (either[v] as number) + 1;
    }
  }
  const out: Partial<Record<ViewClass, number>> = {};
  VIEW_CLASSES.forEach((c, k) => {
    if ((either[k] as number) > 0) out[c] = (both[k] as number) / (either[k] as number);
  });
  return out;
}
