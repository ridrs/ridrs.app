// SPDX-License-Identifier: AGPL-3.0-or-later

import { definePlugin, mediaPlacesCapability, storageMediaCapability } from '@ridrs/contracts';
import { invoke } from '@tauri-apps/api/core';
import { createTauriMediaFiles } from './media.ts';
import { mediaPlaces } from './places.ts';

/**
 * `storage.media` in the native app, and `storage.media-places`, where its videos and music lie
 * (ADR 0131). The media root is known once, at initialization, and does not change with the place.
 */
export default definePlugin({
  async initialize(ctx) {
    ctx.capabilities.provide(storageMediaCapability, createTauriMediaFiles(await invoke<string>('media_root')));
    ctx.capabilities.provide(mediaPlacesCapability, mediaPlaces);
  },
});
