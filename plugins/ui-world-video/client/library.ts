// SPDX-License-Identifier: AGPL-3.0-or-later

export type { TrackPoint } from '@ridrs/ride';
/** Moved to `@ridrs/video-playback` for the route world too (ADR 0155): kept here for its users. */
export {
  loadDownloadedRoute,
  parseGpx,
  type RefinedPart,
  refinedParts,
  type VideoRoute,
  xml,
} from '@ridrs/video-playback';
