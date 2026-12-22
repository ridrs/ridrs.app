// SPDX-License-Identifier: AGPL-3.0-or-later

import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { type DataFetch, type MediaFiles, mediaRangeSize } from '@ridrs/contracts';

/** What the part file was fetched against: a resume asks for the same version of the source. */
interface PartInfo {
  readonly url: string;
  readonly etag?: string;
  readonly size?: number;
}

async function partInfo(file: string): Promise<PartInfo | undefined> {
  return readFile(file, 'utf8').then(
    (text) => JSON.parse(text) as PartInfo,
    () => undefined,
  );
}

const sizeOf = (file: string) =>
  stat(file).then(
    (info) => info.size,
    () => 0,
  );

/**
 * `data.fetch` with Node's `fetch`. The data goes to `<target>.part`, what it was fetched against
 * to `<target>.part.json`. A second fetch of the same URL goes on from the part's end with
 * `Range` and `If-Range`: a source that changed since answers with all of it, which starts over,
 * as does an ETag other than the expected one.
 */
export function createNodeFetch(media: MediaFiles): DataFetch {
  return {
    async fetch(job, onProgress, signal) {
      signal?.throwIfAborted();
      const target = media.location(job.target);
      const part = `${target}.part`;
      const info = `${target}.part.json`;
      await mkdir(dirname(target), { recursive: true });

      const before = await partInfo(info);
      const resumable =
        before?.url === job.url &&
        before.etag !== undefined &&
        (job.expected?.etag === undefined || job.expected.etag === before.etag);
      let offset = resumable ? await sizeOf(part) : 0;
      const headers: Record<string, string> =
        offset > 0 && before?.etag ? { Range: `bytes=${offset}-`, 'If-Range': before.etag } : {};

      // Ready before the request: a stream that breaks drops what has not been read, so the
      // body is read from the moment it arrives.
      const file = await open(part, offset > 0 ? 'r+' : 'w');
      let received = offset;
      let size = Number.NaN;
      let etag: string | undefined;
      let noted: Promise<void> = Promise.resolve();
      try {
        await file.truncate(offset);
        let response = await fetch(job.url, { headers, signal });
        if (response.status === 416 && offset > 0) {
          // A complete-looking part after a crash is not proof of identity. Restart only once.
          await response.body?.cancel();
          response = await fetch(job.url, { signal });
          offset = 0;
        }
        if (response.status !== 200 && response.status !== 206) {
          await response.body?.cancel();
          throw new Error(`${job.url}: HTTP ${response.status}`);
        }
        etag = response.headers.get('etag') ?? undefined;
        const length = response.headers.get('content-length');
        if (response.status === 206) {
          const total = mediaRangeSize(response.headers.get('content-range'), length, offset);
          if (
            !offset ||
            total === undefined ||
            (before?.size !== undefined && before.size !== total) ||
            (etag !== undefined && etag !== before?.etag)
          ) {
            await response.body?.cancel();
            throw new Error(`${job.url}: invalid Content-Range or ETag`);
          }
          size = total;
          etag ??= before?.etag;
        } else {
          size = Number(length ?? Number.NaN);
          if (received > 0) {
            await file.truncate(0);
            received = 0;
          }
        }
        const partInfoToSave: PartInfo = {
          url: job.url,
          etag,
          size: Number.isFinite(size) ? size : undefined,
        };
        noted = writeFile(info, JSON.stringify(partInfoToSave));
        const chunks = response.body?.[Symbol.asyncIterator]();
        if (!chunks) {
          throw new Error(`${job.url}: no body`);
        }
        for (let next = await chunks.next(); !next.done; next = await chunks.next()) {
          const chunk = next.value as Uint8Array;
          if (received + chunk.length > size) throw new Error('Response exceeds Content-Range');
          const { bytesWritten } = await file.write(chunk, 0, chunk.length, received);
          if (bytesWritten !== chunk.length) throw new Error('Incomplete file write');
          received += chunk.length;
          onProgress?.({ received, size: Number.isFinite(size) ? size : undefined });
        }
        await file.sync();
      } finally {
        await file.close();
        await noted;
      }
      if (Number.isFinite(size) && received !== size) {
        throw new Error(`${job.url}: ${received} of ${size} bytes`);
      }
      signal?.throwIfAborted();
      await rename(part, target);
      await rm(info, { force: true });
      return { size: received, etag };
    },
  };
}
