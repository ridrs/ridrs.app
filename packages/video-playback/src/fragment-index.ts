// SPDX-License-Identifier: AGPL-3.0-or-later

import { createStore, get, set } from 'idb-keyval';
import type { RangeReader } from './video-index.ts';

/**
 * The fragment index of a fragmented MP4 (ADR 0161). A video downloaded from YouTube lies in
 * fragments, one after the other, and nothing says where each begins: to open it deep inside,
 * mediabunny reads every fragment before that point. Read once, the times and places of the
 * fragments are kept between rides as an `mfra` box (ISO/IEC 14496-12, 8.8.9), the table a
 * fragmented MP4 may carry at its end. The video is then opened as the file with that box after
 * it, and mediabunny goes straight to the fragment it needs.
 */

export const FRAGMENT_INDEX = Object.freeze({
  /** Bytes of a box header at most: size, type and a 64-bit size. */
  headerBytes: 16,
});

/** A fragment of the video's track: the decode time it begins at, in the track's time scale, and where its `moof` lies. */
export interface Fragment {
  readonly time: number;
  readonly offset: number;
}

/** The fragments of a fragmented MP4's first track that has fragments, in the order of the file. */
export interface FragmentIndex {
  readonly track: number;
  readonly fragments: readonly Fragment[];
}

/** Where fragment indexes are kept between rides, by the key of their file. */
export interface FragmentIndexStore {
  get(key: string): Promise<Uint8Array | undefined>;
  set(key: string, mfra: Uint8Array): Promise<void>;
}

/** The fragment indexes kept in memory: where the WebView has no IndexedDB, as in the scenarios. */
export class MemoryFragmentIndexes implements FragmentIndexStore {
  private readonly kept = new Map<string, Uint8Array>();

  async get(key: string): Promise<Uint8Array | undefined> {
    return this.kept.get(key);
  }

  async set(key: string, mfra: Uint8Array): Promise<void> {
    this.kept.set(key, mfra);
  }

  get size(): number {
    return this.kept.size;
  }

  values(): IterableIterator<Uint8Array> {
    return this.kept.values();
  }

  clear(): void {
    this.kept.clear();
  }
}

let store: FragmentIndexStore | undefined;

/**
 * Where this WebView keeps fragment indexes: IndexedDB (`idb-keyval`, ADR 0161), which the page and
 * the video workers share; in memory where there is none.
 */
export function fragmentIndexStore(): FragmentIndexStore {
  if (!store) {
    if (typeof indexedDB === 'undefined') {
      store = new MemoryFragmentIndexes();
    } else {
      const indexes = createStore('ridrs-video', 'fragment-indexes');
      store = {
        get: (key) => get<Uint8Array>(key, indexes),
        set: (key, mfra) => set(key, mfra, indexes),
      };
    }
  }
  return store;
}

interface Box {
  readonly type: string;
  readonly size: number;
  readonly header: number;
}

/** The box whose header begins at `at` in `bytes`; none where the header is not all there. */
function boxAt(bytes: Uint8Array, at: number): Box | undefined {
  if (at + 8 > bytes.length) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
  const size = view.getUint32(at);
  if (size === 1) {
    if (at + 16 > bytes.length) return undefined;
    return { type, size: Number(view.getBigUint64(at + 8)), header: 16 };
  }
  return { type, size, header: 8 };
}

/** The child boxes of the box content from `from` to `to` in `bytes`. */
function* children(
  bytes: Uint8Array,
  from: number,
  to: number,
): Generator<Box & { readonly at: number }> {
  for (let at = from; at < to; ) {
    const box = boxAt(bytes, at);
    if (!box || box.size < box.header || at + box.size > to) return;
    yield { ...box, at };
    at += box.size;
  }
}

/** The track and the decode time a `moof` box begins its first track fragment at; none without `tfhd` and `tfdt`. */
function fragmentOf(moof: Uint8Array, box: Box): { track: number; time: number } | undefined {
  const view = new DataView(moof.buffer, moof.byteOffset, moof.length);
  for (const traf of children(moof, box.header, box.size)) {
    if (traf.type !== 'traf') continue;
    let track: number | undefined;
    let time: number | undefined;
    for (const child of children(moof, traf.at + traf.header, traf.at + traf.size)) {
      const content = child.at + child.header;
      if (child.type === 'tfhd') track = view.getUint32(content + 4);
      if (child.type === 'tfdt') {
        time =
          moof[content] === 1
            ? Number(view.getBigUint64(content + 4))
            : view.getUint32(content + 4);
      }
    }
    return track === undefined || time === undefined ? undefined : { track, time };
  }
  return undefined;
}

/**
 * Reads the fragment index of a fragmented MP4 of `size` bytes from the headers of its boxes: the
 * whole `moof` of each fragment and the header of its `mdat`, never the media data. One read per
 * fragment where the fragments' `moof` boxes are about as large. None where a fragment does not
 * say when it begins.
 */
export async function readFragmentIndex(
  read: RangeReader,
  size: number,
): Promise<FragmentIndex | undefined> {
  const fragments: Fragment[] = [];
  let track: number | undefined;
  /** Bytes of the last `moof` and the header after it: read at once where the next `moof` is due. */
  let probe: number | undefined;
  for (let offset = 0; offset + 8 <= size; ) {
    let bytes = await read(offset, Math.min(probe ?? FRAGMENT_INDEX.headerBytes, size - offset));
    probe = undefined;
    const box = boxAt(bytes, 0);
    if (!box || box.size === 0) break;
    if (box.size < box.header) throw new Error(`Broken box "${box.type}" at ${offset}`);
    if (box.type !== 'moof') {
      offset += box.size;
      continue;
    }
    if (bytes.length < box.size) bytes = await read(offset, Math.min(box.size + 8, size - offset));
    if (bytes.length < box.size) break;
    const fragment = fragmentOf(bytes, box);
    if (!fragment) return undefined;
    track ??= fragment.track;
    if (fragment.track === track) fragments.push({ time: fragment.time, offset });
    // Its media data is skipped by the size in its header, read with the moof.
    const next = boxAt(bytes, box.size);
    if (next?.type === 'mdat' && next.size >= next.header) {
      offset += box.size + next.size;
      probe = box.size + 8;
    } else offset += box.size;
  }
  return track === undefined || fragments.length === 0 ? undefined : { track, fragments };
}

/**
 * The fragment index of a fragmented MP4 from its segment index (`sidx`, ISO/IEC 14496-12, 8.16.3),
 * which a DASH file such as YouTube's carries before its first fragment: each fragment's size and
 * duration. Only the headers of the boxes up to it and the box itself are read. None where there is
 * none, or where it refers to other segment indexes rather than to fragments.
 *
 * Its times are presentation times in its own time scale, which YouTube and ffmpeg write in the
 * track's; a reader that finds a fragment a little off steps back to the one before.
 */
export async function segmentIndexOf(read: RangeReader): Promise<FragmentIndex | undefined> {
  for (let offset = 0; ; ) {
    const box = boxAt(await read(offset, FRAGMENT_INDEX.headerBytes), 0);
    if (!box || box.size < box.header || box.type === 'moof' || box.type === 'mdat')
      return undefined;
    if (box.type === 'sidx') return segmentIndexIn(await read(offset, box.size), box, offset);
    offset += box.size;
  }
}

function segmentIndexIn(bytes: Uint8Array, box: Box, offset: number): FragmentIndex | undefined {
  if (bytes.length < box.size) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let at = box.header;
  const version = bytes[at];
  const track = view.getUint32(at + 4);
  at += 12; // version, flags, reference_ID, timescale
  const wide = (where: number) =>
    version === 0 ? view.getUint32(where) : Number(view.getBigUint64(where));
  let time = wide(at);
  const first = wide(at + (version === 0 ? 4 : 8));
  at += version === 0 ? 8 : 16;
  const count = view.getUint16(at + 2);
  at += 4;
  let place = offset + box.size + first;
  const fragments: Fragment[] = [];
  for (let i = 0; i < count; i += 1, at += 12) {
    const reference = view.getUint32(at);
    // A reference to another segment index, not to a fragment.
    if (reference >>> 31 === 1) return undefined;
    fragments.push({ time, offset: place });
    place += reference & 0x7fffffff;
    time += view.getUint32(at + 4);
  }
  return fragments.length === 0 ? undefined : { track, fragments };
}

/**
 * The fragment index as an `mfra` box: a `tfra` (version 1, a sync sample at the first sample of
 * every fragment) and the `mfro` whose last four bytes give the size of the box, as a reader looks
 * for it at the end of the file.
 */
export function mfraOf(index: FragmentIndex): Uint8Array {
  const entry = 8 + 8 + 3;
  const tfra = 8 + 4 + 4 + 4 + 4 + entry * index.fragments.length;
  const size = 8 + tfra + 16;
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  const header = (at: number, length: number, type: string) => {
    view.setUint32(at, length);
    for (let i = 0; i < 4; i += 1) bytes[at + 4 + i] = type.charCodeAt(i);
  };
  header(0, size, 'mfra');
  header(8, tfra, 'tfra');
  view.setUint32(16, 0x01_000000); // version 1, no flags
  view.setUint32(20, index.track);
  view.setUint32(24, 0); // one byte each for the numbers of traf, trun and sample
  view.setUint32(28, index.fragments.length);
  index.fragments.forEach(({ time, offset }, i) => {
    const at = 32 + entry * i;
    view.setBigUint64(at, BigInt(time));
    view.setBigUint64(at + 8, BigInt(offset));
    bytes.set([1, 1, 1], at + 16);
  });
  header(8 + tfra, 16, 'mfro');
  view.setUint32(8 + tfra + 12, size);
  return bytes;
}

/** How many fragments an `mfra` box that `mfraOf` wrote lists. */
export function fragmentCount(mfra: Uint8Array): number {
  return new DataView(mfra.buffer, mfra.byteOffset, mfra.length).getUint32(28);
}

/**
 * Whether a file is a fragmented MP4: a `moof` follows its `moov`. Only the headers of the boxes
 * up to it are read; a Matroska or WebM file is none.
 */
export async function isFragmented(read: RangeReader): Promise<boolean> {
  let moov = false;
  for (let offset = 0; ; ) {
    const box = boxAt(await read(offset, FRAGMENT_INDEX.headerBytes), 0);
    if (!box || box.size < box.header || !/^[a-z0-9 ]{4}$/i.test(box.type)) return false;
    if (box.type === 'moof') return moov;
    if (box.type === 'moov') moov = true;
    else if (moov) return false;
    offset += box.size;
  }
}

/** Readings of fragment indexes in progress on this thread, by their store key. */
const reading = new Map<string, Promise<Uint8Array | undefined>>();

/** What a video needs to be opened by its fragment index. */
export interface FragmentIndexAccess {
  /** Reads the file without reading ahead: the index is read from small pieces far apart. */
  readonly read: RangeReader;
  readonly store: FragmentIndexStore;
  /** The file's key, such as its URL. */
  readonly key: string;
}

/** The fragment index of a fragmented MP4 of `size` bytes kept from an earlier reading; none where none is, or the store fails. */
export function keptFragmentIndex(
  access: FragmentIndexAccess,
  size: number,
): Promise<Uint8Array | undefined> {
  return access.store.get(`${access.key} ${size}`).catch(() => undefined);
}

/**
 * The fragment index of a fragmented MP4 of `size` bytes as an `mfra` box: kept from an earlier
 * reading, else read and kept: from its segment index where it has one, else fragment by fragment. None where there is none to read; a store that fails is passed by.
 * A file that carries an `mfra` of its own is given this one after it, which a reader takes.
 */
export function fragmentIndexOf(
  access: FragmentIndexAccess,
  size: number,
): Promise<Uint8Array | undefined> {
  const key = `${access.key} ${size}`;
  let found = reading.get(key);
  if (!found) {
    found = (async () => {
      const kept = await keptFragmentIndex(access, size);
      if (kept) return kept;
      const index =
        (await segmentIndexOf(access.read)) ?? (await readFragmentIndex(access.read, size));
      if (!index) return undefined;
      const mfra = mfraOf(index);
      await access.store.set(key, mfra).catch(() => undefined);
      return mfra;
    })().finally(() => reading.delete(key));
    reading.set(key, found);
  }
  return found;
}

/** The file of `size()` bytes with the `mfra` box after it, as a reader reads it. */
export function withFragmentIndex(
  read: RangeReader,
  size: () => number,
  mfra: Uint8Array,
): { read: RangeReader; size: () => number } {
  return {
    size: () => size() + mfra.length,
    read: async (offset, length) => {
      const end = size();
      if (offset >= end)
        return mfra.subarray(offset - end, Math.min(mfra.length, offset - end + length));
      const file = await read(offset, Math.min(length, end - offset));
      if (offset + length <= end || file.length < end - offset) return file;
      const joined = new Uint8Array(file.length + Math.min(mfra.length, offset + length - end));
      joined.set(file);
      joined.set(mfra.subarray(0, joined.length - file.length), file.length);
      return joined;
    },
  };
}
