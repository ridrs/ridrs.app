// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  assertAppFilePath,
  type MediaEntry,
  type MediaFiles,
  type MediaStreamSource,
  type MediaStreamState,
} from '@ridrs/contracts';
import { Channel, convertFileSrc, invoke } from '@tauri-apps/api/core';

/** The app's scheme for media in the WebView (crates/ridrs-media/src/protocol.rs). */
const SCHEME = 'ridrs-media';

/**
 * `storage.media` in the native app: `media` in the app data directory, through the app's
 * `media_*` commands (crates/ridrs-media). The app's `ridrs-media://` scheme serves its files to
 * the WebView by range; a URL names the media path, never a path of the device (ADR 0067). A
 * streamed path is served by the same scheme, from a cache the app fills from the source (ADR 0178).
 *
 * `location` stays below `root` also where the rider chose another place for videos and music:
 * `process_run` turns such an argument into where that media lies as the program starts (ADR 0131).
 */
export function createTauriMediaFiles(root: string): MediaFiles {
  const location = (path: string) => `${root}/${assertAppFilePath(path)}`;
  return {
    exists: (path) => invoke<boolean>('media_exists', { path: assertAppFilePath(path) }),
    async read(path) {
      return new Uint8Array(
        await invoke<ArrayBuffer>('media_read', { path: assertAppFilePath(path) }),
      );
    },
    async write(path, bytes) {
      await invoke('media_write', { path: assertAppFilePath(path), bytes: [...bytes] });
    },
    async move(from, to) {
      await invoke('media_move', { from: assertAppFilePath(from), to: assertAppFilePath(to) });
    },
    async remove(path) {
      await invoke('media_remove', { path: assertAppFilePath(path) });
    },
    location,
    url: (path) => convertFileSrc(assertAppFilePath(path), SCHEME),
    entries: (folder) =>
      invoke<MediaEntry[]>('media_entries', { folder: assertAppFilePath(folder) }),
    async cachedStream(path) {
      const checked = assertAppFilePath(path);
      const size = await invoke<number | null>('media_stream_cached', { path: checked });
      return size
        ? { size, close: () => invoke<void>('media_stream_close', { path: checked }) }
        : undefined;
    },
    async saveStream(path, progress, signal) {
      signal.throwIfAborted();
      const job = 'stream-save-' + crypto.randomUUID();
      const onProgress = new Channel<{ received: number }>();
      onProgress.onmessage = ({ received }) => progress(received);
      const cancel = () => void invoke('media_fetch_cancel', { job });
      signal.addEventListener('abort', cancel, { once: true });
      try {
        await invoke('media_stream_save', { path: assertAppFilePath(path), job, onProgress });
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    },
    async stream(path, source, onChange) {
      const checked = assertAppFilePath(path);
      const changes = new Channel<MediaStreamState>();
      changes.onmessage = onChange;
      await invoke('media_stream_open', { path: checked, source, onChange: changes });
      return {
        async probe(bytes) {
          const rate = await invoke<number>('media_stream_probe', { path: checked, bytes });
          // Older downloaders compare the result directly with playback cost. Zero would reject a warm stream.
          return rate === 0 ? Number.POSITIVE_INFINITY : rate;
        },
        renew: (next: MediaStreamSource) =>
          invoke<void>('media_stream_renew', { path: checked, source: next }),
        state: () => invoke<MediaStreamState>('media_stream_state', { path: checked }),
        close: () => invoke<void>('media_stream_close', { path: checked }),
      };
    },
    async writeFrom(url, path) {
      // An asset of the app's bundle, as the WebView loads it; its bytes travel raw, not as JSON.
      const answer = await fetch(url);
      if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
      await invoke('media_write_raw', new Uint8Array(await answer.arrayBuffer()), {
        headers: { 'x-media-path': encodeURIComponent(assertAppFilePath(path)) },
      });
    },
  };
}
