// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineCapability } from './capabilities.ts';
import { defineService } from './services.ts';

/**
 * Where the downloaded videos and music lie (ADR 0131).
 *
 * - `path` the folder on the device, to show it.
 * - `external` whether the rider chose it; otherwise it is the app's own.
 * - `connected` whether it can be reached now: the drive of a chosen folder may be missing.
 * - `rest` while some media still lies in the place before: `waiting` to be moved, or `stopped`
 *   because the rider cancelled the move. It can be used from there.
 */
export const mediaPlaceSchema = z
  .object({
    path: z.string().min(1),
    external: z.boolean(),
    connected: z.boolean(),
    rest: z.enum(['waiting', 'stopped']).optional(),
  })
  .strict();

export type MediaPlace = z.infer<typeof mediaPlaceSchema>;

/** Chooses where the media storage keeps downloaded videos and music, and moves them (ADR 0131). */
export interface MediaPlaces {
  read(): Promise<MediaPlace>;
  /**
   * Asks for a folder in the system's dialog and makes it the place; `false` when the rider
   * cancelled, rejects with the reason for a folder that cannot be used. Moves nothing yet.
   * Only the rider names a folder, in the dialog: no plugin can.
   */
  choose(): Promise<boolean>;
  /** Makes the app's own folder the place. Moves nothing yet. */
  useDevice(): Promise<void>;
  /**
   * Moves what lies in the place before, or joins the move under way. `progress` gets the share
   * done, 0 to 1. Resolves with whether all of it was moved: `false` when `signal` stopped it.
   * All media can be used throughout, and after a stop or a failure.
   */
  move(progress: (share: number) => void, signal: AbortSignal): Promise<boolean>;
  /** Holds the move under way, and any later one, or lets it go on. */
  pause(paused: boolean): Promise<void>;
}

export const mediaPlacesCapability = defineCapability<
  MediaPlaces,
  'single',
  'storage.media-places'
>('storage.media-places', { cardinality: 'single' });

/** The only key of `storage.media-place`. */
export const MEDIA_PLACE_KEY = 'media';

/** The place and whether media is being moved there; absent where the storage cannot move. */
export const mediaPlaceState = defineState(
  'storage.media-place',
  mediaPlaceSchema.extend({ moving: z.boolean() }).strict(),
);

/**
 * Changes the place and moves all media there at once: `choose` asks for a folder, `device` is the
 * app's own. `move-on` moves the rest after a stop or a failure. Answers once the move began;
 * `changed` is false when the rider closed the dialog.
 */
export const mediaPlaceSetService = defineService('storage.set-media-place', {
  request: z.object({ action: z.enum(['choose', 'device', 'move-on']) }).strict(),
  response: z.object({ changed: z.boolean() }).strict(),
});
