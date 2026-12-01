// SPDX-License-Identifier: AGPL-3.0-or-later

import type { MediaPlace, MediaPlaces } from '@ridrs/contracts';
import { Channel, invoke } from '@tauri-apps/api/core';

/** An error of a command is its text; the job and the settings show it as the reason. */
const command = <T>(name: string, args?: Record<string, unknown>): Promise<T> =>
  invoke<T>(name, args).catch((error: unknown) => {
    throw error instanceof Error ? error : new Error(String(error));
  });

/**
 * `storage.media-places` in the native app (ADR 0131): the app's `media_place_*` commands. The
 * folder is chosen in the system's dialog, opened from Rust: the WebView cannot name one.
 */
export const mediaPlaces: MediaPlaces = {
  async read() {
    // An absent field of a Rust answer is null.
    const { rest, ...place } = await command<Omit<MediaPlace, 'rest'> & { rest: MediaPlace['rest'] | null }>(
      'media_place',
    );
    return rest ? { ...place, rest } : place;
  },
  choose: () => command<boolean>('media_place_choose'),
  async useDevice() {
    await command('media_place_device');
  },
  async move(progress, signal) {
    const shares = new Channel<{ received: number; size: number | null }>();
    shares.onmessage = ({ received, size }) => progress(size ? received / size : 1);
    const cancel = () => void invoke('media_place_cancel').catch(() => undefined);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const moved = command<boolean>('media_place_move', { onProgress: shares });
      // Cancelled before the move began: it begins and stops at once.
      if (signal.aborted) cancel();
      return await moved;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  },
  async pause(paused) {
    await command('media_place_pause', { paused });
  },
};
