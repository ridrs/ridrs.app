// SPDX-License-Identifier: Apache-2.0

import { defineCapability } from './capabilities.ts';
import { RidrsError } from './diagnostics.ts';

/**
 * Files in the app's data directory. Paths are relative and `/`-separated; the provider decides
 * where the root is (an OS app-data directory, the Tauri app container, memory in tests).
 */
export interface AppFiles {
  /** Appends UTF-8 text, creating the file (and its directories) if needed. */
  append(path: string, text: string): Promise<void>;
  /** Writes the whole file, creating or replacing it. */
  write(path: string, bytes: Uint8Array): Promise<void>;
  /**
   * Replaces the whole file atomically (ADR 0054): a temporary file, flushed to the disk and
   * renamed over the old one. After a crash the file is the old one or the new one.
   */
  replace(path: string, bytes: Uint8Array): Promise<void>;
  /** Resolves once what was appended to `path` is on the disk (ADR 0055). */
  sync(path: string): Promise<void>;
  read(path: string): Promise<Uint8Array>;
  /** The files directly in `directory`, sorted by path; an absent directory is empty. */
  list(directory: string): Promise<readonly AppFileEntry[]>;
  remove(path: string): Promise<void>;
}

export interface AppFileEntry {
  /** Relative to the root, like the paths passed in. */
  readonly path: string;
  readonly bytes: number;
}

export const storageAppFilesCapability = defineCapability<AppFiles, 'single', 'storage.app-files'>(
  'storage.app-files',
  { cardinality: 'single' },
);

/**
 * Large media on the device, such as downloaded video routes (docs/ideas/video-sources.md), apart
 * from the app files. Paths are relative and `/`-separated, checked like app file paths.
 */
export interface MediaFiles {
  /** Whether a file is there. */
  exists(path: string): Promise<boolean>;
  /**
   * A small file, whole: never a video. Below a video route's folder also an entry of its package
   * `route.ride`, as {@link MediaFiles.entries} lists it (ADR 0094).
   */
  read(path: string): Promise<Uint8Array>;
  write(path: string, bytes: Uint8Array): Promise<void>;
  /** Moves a file or a folder with everything in it, creating the target's directories; replaces a file there. */
  move(from: string, to: string): Promise<void>;
  /** A file, or a directory with everything in it; a missing one is not an error. */
  remove(path: string): Promise<void>;
  /**
   * Where the file lies for providers on the same platform that write media themselves, such as
   * `data.fetch` and `data.archive`: an absolute path on the device.
   */
  location(path: string): string;
  /** A URL the UI can read the file from, by range for a video. */
  url(path: string): string;
  /**
   * Copies a file the app ships, at `url` (a plugin's own, `new URL(…, import.meta.url)`), to the
   * media path `path`, creating its directories; replaces a file there.
   */
  writeFrom(url: string, path: string): Promise<void>;
  /**
   * The entries of the video route in the folder `folder` (ADR 0094): those of its package
   * `route.ride` and the files beside it, which replace an entry of their path (letters compared
   * without case) or add one. Hidden files are none; a missing folder has none.
   */
  entries(folder: string): Promise<readonly MediaEntry[]>;
  /** Reopens a complete cache without a URL, or returns nothing if a range is missing. */
  cachedStream?(path: string): Promise<{ size: number; close(): Promise<void> } | undefined>;
  /** Saves the open stream permanently at its path, filling only missing ranges. */
  saveStream?(
    path: string,
    progress: (received: number) => void,
    signal: AbortSignal,
  ): Promise<void>;
  /**
   * Streams `source` at the media path `path` (ADR 0178): from then on {@link MediaFiles.url} of
   * `path` serves the source's bytes by range, before any file there. A read waits until its bytes
   * arrive. The native app caches them on the device. `onChange` reports waiting and interrupted
   * reads, throughput, URL needs and failures. Streaming at a path again replaces the stream.
   */
  stream(
    path: string,
    source: MediaStreamSource,
    onChange: (state: MediaStreamState) => void,
  ): Promise<MediaStream>;
}

/**
 * A single media response must describe the entire requested interval. For a resume the end
 * is the file's last byte. The caller must also check the number of bytes actually delivered.
 */
export function mediaRangeSize(
  contentRange: string | null,
  contentLength: string | null,
  start: number,
  expected?: { endInclusive: number; size: number },
): number | undefined {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(contentRange ?? '');
  if (!match) return undefined;
  const from = Number(match[1]);
  const end = Number(match[2]);
  const size = Number(match[3]);
  if (
    !Number.isSafeInteger(size) ||
    from !== start ||
    end < from ||
    end >= size ||
    end !== (expected?.endInclusive ?? size - 1) ||
    (expected && size !== expected.size) ||
    (contentLength !== null &&
      (!/^\d+$/.test(contentLength) || Number(contentLength) !== end - from + 1))
  ) {
    return undefined;
  }
  return size;
}

/** Where the bytes of a stream come from: a URL of a file of `size` bytes that answers ranges. */
export interface MediaStreamSource {
  readonly url: string;
  readonly size: number;
  /** Headers of every request to the URL. */
  readonly headers?: Readonly<Record<string, string>>;
  /** When the URL stops working, in milliseconds since 1970, where the source says so. */
  readonly expires?: number;
  /** The least rate in bytes per second the stream should reach; below it the URL is throttled. */
  readonly minRate?: number;
}

/**
 * Why a stream needs a new URL: it expires within 30 minutes, the source refused it (403 or 410),
 * or it came slower than its least rate for 20 s.
 */
export type MediaStreamNeed = 'expiring' | 'refused' | 'throttled';

/** What a stream holds, and what it needs. */
export interface MediaStreamState {
  readonly size: number;
  /** Bytes in the cache on the device; 0 where the provider keeps none. */
  readonly cached: number;
  /** A throughput sample over active transfers, excluding idle time and cache hits. */
  readonly bytesPerSecond?: number;
  /** A player read is waiting for missing bytes, or the last such read failed. */
  readonly buffering?: boolean;
  readonly interrupted?: boolean;
  readonly needsUrl?: MediaStreamNeed;
  /** Why the stream gave up, such as a new URL of another size. */
  readonly failed?: string;
}

/** A stream at a media path. */
export interface MediaStream {
  /**
   * Warm the opening bytes. A finite result measures network bytes per second excluding hits.
   * Positive infinity means the whole sample was local and imposes no network limit on startup.
   * Do not use the sentinel as a bandwidth measurement.
   */
  probe?(bytes: number): Promise<number>;
  /** Gives the stream a new URL of the same size; one of another size fails the stream. */
  renew(source: MediaStreamSource): Promise<void>;
  state(): Promise<MediaStreamState>;
  /** Ends the stream; its path serves its file again, if there is one. The cache stays. */
  close(): Promise<void>;
}

/** An entry of a video route's folder: its path in the folder, `/`-separated, and its bytes. */
export interface MediaEntry {
  readonly path: string;
  readonly size: number;
  /**
   * For an entry of the package: whether it is kept as it is, not compressed, so that it can be
   * read by range from the package. None for a file of the folder.
   */
  readonly stored?: boolean;
}

export const storageMediaCapability = defineCapability<MediaFiles, 'single', 'storage.media'>(
  'storage.media',
  { cardinality: 'single' },
);

/**
 * Secrets such as access tokens, kept without asking the rider (ADR 0053). Keys are
 * dotted ids (`intervals-icu.token`); values are UTF-8 text. Secrets never go into events, logs,
 * recordings or app files.
 */
export interface Secrets {
  /** `undefined` when nothing is stored under `key`. */
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  /** Removing a missing key is not an error. */
  remove(key: string): Promise<void>;
}

export const storageSecretsCapability = defineCapability<Secrets, 'single', 'storage.secrets'>(
  'storage.secrets',
  { cardinality: 'single' },
);

/**
 * Throws `invalid-path` unless `path` is relative, `/`-separated and free of `.`, `..` and empty
 * segments. Every provider checks paths with this before touching storage.
 */
export function assertAppFilePath(path: string): string {
  const segments = path.split('/');
  const valid =
    path.length > 0 &&
    !path.includes('\\') &&
    !/^[a-zA-Z]:/.test(path) &&
    segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
  if (!valid) {
    throw new RidrsError('invalid-path', `Invalid app file path "${path}"`);
  }
  return path;
}
