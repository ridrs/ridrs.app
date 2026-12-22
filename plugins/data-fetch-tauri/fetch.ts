// SPDX-License-Identifier: AGPL-3.0-or-later

import { assertAppFilePath, type DataFetch, type DataFetchProgress } from '@ridrs/contracts';
import { Channel, invoke } from '@tauri-apps/api/core';

/**
 * `data.fetch` in the native app: the app's `media_fetch` command downloads in Rust, straight into
 * the media storage, resumable (crates/ridrs-media/src/fetch.rs). Progress comes over a channel;
 * aborting the signal cancels the download and keeps its part.
 */
export function createTauriFetch(): DataFetch {
  return {
    fetch: transfer(),
    async active() {
      const jobs = await invoke<{ job: string; target: string }[]>('media_fetch_active');
      return new Map(jobs.map(({ target, job }) => [target, transfer(job)]));
    },
  };
}

function transfer(existing?: string): DataFetch['fetch'] {
  return async (job, onProgress, signal) => {
    signal?.throwIfAborted();
    const identity =
      existing === undefined
        ? { job: `fetch-${crypto.randomUUID()}` }
        : { job: existing, listener: crypto.randomUUID() };
    const progress = new Channel<{ received: number; size: number | null }>();
    progress.onmessage = ({ received, size }) =>
      onProgress?.({ received, size: size ?? undefined } satisfies DataFetchProgress);
    const cancel = () => void invoke('media_fetch_cancel', identity);
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      const command = existing === undefined ? 'media_fetch' : 'media_fetch_attach';
      const result = await invoke<{ size: number; etag: string | null }>(command, {
        ...identity,
        url: job.url,
        target: assertAppFilePath(job.target),
        expectedEtag: job.expected?.etag ?? null,
        onProgress: progress,
      });
      return { size: result.size, etag: result.etag ?? undefined };
    } finally {
      progress.onmessage = () => {};
      signal?.removeEventListener('abort', cancel);
    }
  };
}
