// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RangeReader } from './video-index.ts';
import type { SampleReader, VideoSource } from './video-source.ts';

export const READ_AHEAD = Object.freeze({
  /** Bytes per request to the file: a share answers few large requests far better than many small ones. */
  blockBytes: 4 * 1024 * 1024,
  /** s of video kept read ahead of the rider, from the bitrate measured as the video plays. */
  aheadSeconds: 60,
  /** Bytes held at most, read ahead and kept behind together. */
  maxBytes: 256 * 1024 * 1024,
  /** Bytes read ahead until the bitrate is known. */
  initialAheadBytes: 32 * 1024 * 1024,
  /** Blocks read ahead at the same time; a read the player waits for is never held back. */
  parallel: 2,
  /** Bytes a read may start after the end of the last one and still go on from it. */
  gapBytes: 64 * 1024,
  /** s of video a stream behind the URL fetches ahead onto the device (ADR 0178). */
  streamAheadSeconds: 300,
});

export interface ReadAheadOptions {
  readonly blockBytes?: number;
  readonly maxBytes?: number;
  readonly initialAheadBytes?: number;
  readonly parallel?: number;
}

/** A reader over the file that reads it in blocks and keeps a stretch ahead of the last read. */
export interface ReadAhead {
  readonly read: RangeReader;
  /** How far ahead of the last read (bytes) the reader keeps the file, within `maxBytes`. */
  aheadBytes(bytes: number): void;
  /** Bytes held now and the most held at once. */
  readonly held: number;
  readonly mostHeld: number;
  /** Bytes held contiguously from the end of the last read on: how far the reader is ahead. */
  readonly bytesAhead: number;
}

interface Block {
  bytes: Uint8Array | undefined;
  readonly promise: Promise<Uint8Array>;
}

/**
 * Reads a file in blocks of `blockBytes` and reads ahead of where the reads go. As long as the reads
 * go forward, the stretch read ahead grows (doubling up to `aheadBytes`), so a few scattered reads,
 * such as those of a container's index, cost no more than their blocks. Blocks the reads wait for
 * are asked for at once; those ahead at most `parallel` at a time. When more than `maxBytes` are
 * held, the blocks farthest from the last read go first, those behind it before those ahead.
 */
export function readAhead(
  read: RangeReader,
  size: () => number,
  options: ReadAheadOptions = {},
): ReadAhead {
  const blockBytes = options.blockBytes ?? READ_AHEAD.blockBytes;
  const maxBytes = options.maxBytes ?? READ_AHEAD.maxBytes;
  const parallel = options.parallel ?? READ_AHEAD.parallel;
  /** Blocks ahead at most: the bound leaves room for the block read and the one behind it. */
  const maxAhead = () => Math.max(1, Math.floor(maxBytes / blockBytes) - 2);
  let target = Math.min(
    maxAhead(),
    Math.ceil((options.initialAheadBytes ?? READ_AHEAD.initialAheadBytes) / blockBytes),
  );
  const blocks = new Map<number, Block>();
  let held = 0;
  let mostHeld = 0;
  let inFlight = 0;
  /** The block of the end of the last read, and how many reads in a row went forward. */
  let cursor = 0;
  let streak = 0;
  let lastEnd = -1;
  /** Bytes read on from the last jump without a gap. */
  let run = 0;
  /** Blocks read ahead of the cursor: doubling with every forward read up to the target. */
  const window = () => Math.min(target, 2 ** Math.min(streak, 30));

  const blockCount = () => Math.ceil(size() / blockBytes);

  const evict = () => {
    if (held <= maxBytes) {
      return;
    }
    const victims = [...blocks.entries()]
      .filter(([index, block]) => block.bytes !== undefined && index !== cursor)
      // Behind before ahead, then the farthest first.
      .sort(
        ([a], [b]) =>
          (a < cursor ? cursor - a + 1e9 : a - cursor) -
          (b < cursor ? cursor - b + 1e9 : b - cursor),
      )
      .reverse();
    for (const [index, block] of victims) {
      if (held <= maxBytes) {
        break;
      }
      blocks.delete(index);
      held -= block.bytes?.length ?? 0;
    }
  };

  const fetchBlock = (index: number): Block => {
    const found = blocks.get(index);
    if (found) {
      return found;
    }
    inFlight += 1;
    const block: Block = {
      bytes: undefined,
      promise: read(index * blockBytes, blockBytes).then(
        (bytes) => {
          inFlight -= 1;
          if (blocks.get(index) === block) {
            block.bytes = bytes;
            held += bytes.length;
            evict();
            mostHeld = Math.max(mostHeld, held);
          }
          pump();
          return bytes;
        },
        (error: unknown) => {
          inFlight -= 1;
          // A failed block is asked for again by the next read that needs it.
          if (blocks.get(index) === block) {
            blocks.delete(index);
          }
          throw error;
        },
      ),
    };
    // A block read ahead that fails is no one's error until a read needs it.
    block.promise.catch(() => undefined);
    blocks.set(index, block);
    return block;
  };

  /** Asks for the next missing blocks ahead of the cursor, `parallel` at a time. */
  const pump = () => {
    const count = blockCount();
    for (
      let index = cursor + 1;
      index <= cursor + window() && index < count && inFlight < parallel;
      index += 1
    ) {
      if (!blocks.has(index)) {
        fetchBlock(index);
      }
    }
  };

  const readRange: RangeReader = async (offset, length) => {
    const end = Math.min(offset + length, size());
    if (end <= offset) {
      return new Uint8Array();
    }
    // Forward without a gap (a container's own headers between samples aside): the player plays.
    const gap = Math.min(READ_AHEAD.gapBytes, blockBytes);
    // Opening a file reads it from its start on, header by header.
    const opening = lastEnd < 0 && offset === 0;
    const sequential =
      opening || (lastEnd >= 0 && offset >= lastEnd - blockBytes && offset <= lastEnd + gap);
    // The player plays once the reads have gone on without a jump for more than `gap`: an index
    // lookup reads a box's header and then its body, and jumps on to the next box.
    if (opening) {
      run = Number.POSITIVE_INFINITY;
    } else {
      run = sequential ? run + Math.max(0, end - Math.max(offset, lastEnd)) : end - offset;
    }
    const playing = sequential && run > gap;
    streak = playing ? streak + 1 : 0;
    lastEnd = sequential ? Math.max(lastEnd, end) : end;
    const first = Math.floor(offset / blockBytes);
    const last = Math.floor((end - 1) / blockBytes);
    // A read that jumps, such as an index lookup's, reads just what it asks unless it is held:
    // otherwise a lookup that hops through a long fragmented video would read all of it in blocks.
    if (!playing) {
      let held = true;
      for (let index = first; index <= last && held; index += 1) {
        held = blocks.has(index);
      }
      if (!held) {
        return read(offset, end - offset);
      }
    }
    cursor = last;
    const parts: Promise<Uint8Array>[] = [];
    for (let index = first; index <= cursor; index += 1) {
      parts.push(fetchBlock(index).promise);
    }
    pump();
    const loaded = await Promise.all(parts);
    const start = offset - first * blockBytes;
    if (loaded.length === 1) {
      const only = loaded[0] as Uint8Array;
      return only.subarray(start, Math.min(only.length, start + (end - offset)));
    }
    const out = new Uint8Array(end - offset);
    let at = 0;
    loaded.forEach((bytes, i) => {
      const from = i === 0 ? start : 0;
      const take = Math.min(bytes.length - from, out.length - at);
      if (take > 0) {
        out.set(bytes.subarray(from, from + take), at);
        at += take;
      }
    });
    return out.subarray(0, at);
  };

  return {
    read: readRange,
    aheadBytes(bytes) {
      target = Math.min(maxAhead(), Math.max(1, Math.ceil(bytes / blockBytes)));
      pump();
    },
    get held() {
      return held;
    },
    get mostHeld() {
      return mostHeld;
    },
    get bytesAhead() {
      let index = cursor + 1;
      while (blocks.get(index)?.bytes !== undefined) {
        index += 1;
      }
      return Math.max(0, Math.min(size(), index * blockBytes) - Math.max(0, lastEnd));
    },
  };
}

/**
 * A video whose file is read through `cache`: the samples it gives measure the video's bitrate,
 * and the cache keeps `aheadSeconds` of video at that bitrate read ahead. `bitrate` hears the
 * measured bytes per second of video.
 */
export function readAheadVideo(
  video: VideoSource,
  cache: ReadAhead,
  aheadSeconds: number = READ_AHEAD.aheadSeconds,
  bitrate: (bytesPerSecond: number) => void = () => undefined,
): VideoSource {
  return {
    ...video,
    samplesFrom: (keyframe): SampleReader => {
      const samples = video.samplesFrom(keyframe);
      // Measured over what this reader gave: a jump to another keyframe starts a new reader.
      let bytes = 0;
      let from = Number.POSITIVE_INFINITY;
      let to = Number.NEGATIVE_INFINITY;
      return async () => {
        const batch = await samples();
        for (const sample of batch) {
          bytes += sample.data.length;
          from = Math.min(from, sample.time);
          to = Math.max(to, sample.time);
        }
        // Once a second of video was given, the bitrate is good enough to size the stretch ahead.
        if (to - from >= 1) {
          cache.aheadBytes((bytes / (to - from)) * aheadSeconds);
          bitrate(bytes / (to - from));
        }
        return batch;
      };
    },
  };
}
