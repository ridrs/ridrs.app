// SPDX-License-Identifier: Apache-2.0

import { defineCapability } from './capabilities.ts';

/** A file to fetch into the media storage (`storage.media`). */
export interface DataFetchJob {
  readonly url: string;
  /** Media path of the finished file; until it is complete the data lies in `<target>.part`. */
  readonly target: string;
  /** What the source said about the file before, e.g. in a catalog; a different ETag starts over. */
  readonly expected?: { readonly size?: number; readonly etag?: string };
}

/** How far a download, a copy or an unpacking is, in bytes. */
export interface DataFetchProgress {
  readonly received: number;
  /** Bytes in all, once known. */
  readonly size?: number;
}

/**
 * Large downloads that survive interruptions (docs/ideas/video-sources.md). The provider decides
 * how the bytes travel (Rust in the native app); it knows nothing about what they are. A partial
 * file goes on where it stopped while the source is unchanged.
 */
export interface DataFetch {
  /**
   * Transfers still running after a page reload, by media path. Calling an entry takes over
   * progress, cancellation and completion for that exact request. It never starts another one.
   */
  active?(): Promise<ReadonlyMap<string, DataFetch['fetch']>>;
  /** Resolves once `target` is complete; rejects on a failure or when `signal` aborts, keeping the part. */
  fetch(
    job: DataFetchJob,
    onProgress?: (progress: DataFetchProgress) => void,
    signal?: AbortSignal,
  ): Promise<{ readonly size: number; readonly etag?: string }>;
}

export const dataFetchCapability = defineCapability<DataFetch, 'single', 'data.fetch'>(
  'data.fetch',
  {
    cardinality: 'single',
  },
);

/** Archives in the media storage, unpacked by a provider of the platform. */
export interface DataArchive {
  /**
   * Unpacks every file of a ZIP into `directory` (media paths); resolves to the files' media paths.
   * `onProgress` hears of the bytes unpacked of the ZIP's files, unpacked, now and then.
   */
  extract(
    archive: string,
    directory: string,
    onProgress?: (progress: DataFetchProgress) => void,
  ): Promise<readonly string[]>;
}

export const dataArchiveCapability = defineCapability<DataArchive, 'single', 'data.archive'>(
  'data.archive',
  {
    cardinality: 'single',
  },
);

/** A file the rider chose, not yet in the media storage. */
export interface PickedFile {
  /** Its name with its extension, e.g. `Col de la Madone.zip`; never its place on the device. */
  readonly name: string;
  /** Bytes. */
  readonly size: number;
  /** What a preview or an import may read of it before it is stored (ADR 0093, 0094). */
  peek(): Promise<FilePeek>;
  /**
   * Copies it to the media path `target`, creating its directories; once, or `extractTo`.
   * `onProgress` hears of the bytes copied now and then. On the same volume of a Mac it is a
   * clone: no bytes are written.
   */
  copyTo(target: string, onProgress?: (progress: DataFetchProgress) => void): Promise<void>;
  /**
   * Unpacks every file of it, a ZIP, into the media folder `directory` at its path in the ZIP,
   * straight from where it lies; once, or `copyTo`. A name that would leave the folder refuses
   * the whole ZIP. `onProgress` hears of the bytes unpacked now and then.
   */
  extractTo(directory: string, onProgress?: (progress: DataFetchProgress) => void): Promise<void>;
}

/**
 * Files the rider brings into the media storage, chosen in the system's open dialog (ADR 0090).
 * The provider of the platform opens the dialog and copies; the caller never learns where the
 * file lies, and reads it only once it is a media file.
 */
export interface DataPick {
  /** Resolves once the dialog closed: the chosen file, or nothing when the rider cancelled. */
  pick(filter: {
    readonly name: string;
    readonly extensions: readonly string[];
  }): Promise<PickedFile | undefined>;
}

export const dataPickCapability = defineCapability<DataPick, 'single', 'data.pick'>('data.pick', {
  cardinality: 'single',
});

/** Bytes a peek reads of one file or of one entry of a ZIP, at most. */
export const PEEK_LIMIT = 8 * 1024 * 1024;

/** The entries of a ZIP whose bytes a peek reads: control files, tracks, workouts and route pictures. */
export const PEEK_EXTENSIONS = [
  'xml',
  'gpx',
  'json',
  'zwo',
  'fit',
  'erg',
  'mrc',
  'tcx',
  'txt',
  'md',
  'png',
  'jpg',
] as const;

/** One entry of a chosen or dropped ZIP. */
export interface PeekedEntry {
  /** Its path inside the ZIP, e.g. `FR_Test.gpx`. */
  readonly name: string;
  /** Bytes, unpacked. */
  readonly size: number;
  /** Its bytes, for an entry of {@link PEEK_EXTENSIONS} up to {@link PEEK_LIMIT}. */
  readonly bytes?: Uint8Array;
  /** Whether it is kept as it is, not compressed (method 0): it can be read by range from the ZIP. */
  readonly stored?: boolean;
}

/** What a preview or an import may read of a chosen or dropped file before it is stored. */
export interface FilePeek {
  /** The file's bytes, when it is no ZIP and at most {@link PEEK_LIMIT}. */
  readonly bytes?: Uint8Array;
  /** Its entries, when it is a ZIP; a ZIP that cannot be read has none. */
  readonly entries?: readonly PeekedEntry[];
}

/** A file dragged onto the window: a {@link PickedFile} of a drag. */
export interface DroppedFile extends PickedFile {
  /** Unique while the app runs. */
  readonly id: string;
  /**
   * Removes the file from where it lies on the device: the rider moved it into ridrs instead of
   * copying it. Called once what it holds is in ridrs, also after its drag is over.
   */
  removeOriginal(): Promise<void>;
}

/** Files dragged over the window, let go on it, or taken out of it again. */
export type DropEvent =
  | { readonly kind: 'enter'; readonly files: readonly DroppedFile[] }
  | { readonly kind: 'drop'; readonly files: readonly DroppedFile[] }
  | { readonly kind: 'leave' };

/**
 * Files the rider drags onto the window (ADR 0093). The provider of the platform reads what is
 * dragged while it hovers and keeps where the files lie to itself, as `data.pick` does; a file
 * is good for one copy and for the drag it came with and the drop that follows it.
 */
export interface DataDrop {
  /** Tells `listener` of every drag from now on; returns its end. */
  subscribe(listener: (event: DropEvent) => void): () => void;
  /** A file of the drag on its way or of the last drop; nothing once it is gone. */
  file(id: string): DroppedFile | undefined;
}

export const dataDropCapability = defineCapability<DataDrop, 'single', 'data.drop'>('data.drop', {
  cardinality: 'single',
});

/**
 * Pictures made smaller on the platform (ADR 0094): the small picture of a route's card from its
 * full one. A WebView draws it on a canvas; a host without one has no provider.
 */
export interface DataPicture {
  /**
   * A JPEG of the picture `bytes` (a JPEG or a PNG) at most `width` px wide, its proportions kept;
   * a smaller picture keeps its size.
   */
  shrink(bytes: Uint8Array, width: number): Promise<Uint8Array>;
}

export const dataPictureCapability = defineCapability<DataPicture, 'single', 'data.picture'>(
  'data.picture',
  { cardinality: 'single' },
);
