// SPDX-License-Identifier: AGPL-3.0-or-later

import { createFile, DataStream, Endianness, MP4BoxBuffer } from 'mp4box';

/**
 * A video's samples as the decoder needs them (ADR 0061): where each lies in the file, in decode
 * order, when it is shown and whether it is a keyframe. Typed arrays: a long route has 300 000.
 */
export interface VideoIndex {
  /** The WebCodecs codec string, e.g. `avc1.64001f` or `av01.0.05M.08`. */
  readonly codec: string;
  readonly width: number;
  readonly height: number;
  /** The codec configuration record (`avcC`, `av1C`, …) without its box header; none for some codecs. */
  readonly description?: Uint8Array;
  /** The colour the container declares (`colr` nclx, else `vpcC`); none when it declares none. */
  readonly colour?: VideoColour;
  /** The display the video was mastered on (`mdcv` or `SmDm`); none when the container does not say. */
  readonly mastering?: MasteringDisplay;
  /** The video's light levels (`clli` or `CoLL`); none when the container does not say. */
  readonly contentLight?: ContentLight;
  /** Byte offset in the file, per sample in decode order. */
  readonly offsets: Float64Array;
  readonly sizes: Uint32Array;
  /** s from the first shown frame, per sample in decode order. */
  readonly times: Float64Array;
  /** 1 for a keyframe. */
  readonly keyframes: Uint8Array;
}

/**
 * A video's colour as code points of ISO/IEC 23091-2 (H.273): primaries (1 BT.709, 9 BT.2020),
 * transfer (1 BT.709, 16 PQ, 18 HLG) and matrix (1 BT.709, 9 BT.2020 non-constant luminance).
 * Read from the container, not from the decoded frames: WebKit labels decoded VP9 as BT.709
 * whatever it is (ADR 0091).
 */
export interface VideoColour {
  readonly primaries: number;
  readonly transfer: number;
  readonly matrix: number;
  readonly fullRange: boolean;
}

/** The display an HDR video was mastered on (SMPTE ST 2086): CIE 1931 xy chromaticities and cd/m². */
export interface MasteringDisplay {
  readonly red: readonly [number, number];
  readonly green: readonly [number, number];
  readonly blue: readonly [number, number];
  readonly white: readonly [number, number];
  readonly maxLuminance: number;
  readonly minLuminance: number;
}

/** An HDR video's light levels (CTA-861.3), cd/m²: its brightest pixel and its brightest frame on average. */
export interface ContentLight {
  readonly maxCll: number;
  readonly maxFall: number;
}

/** Fetches `length` bytes of the file from `offset`. */
export type RangeReader = (offset: number, length: number) => Promise<Uint8Array>;

/** A range reader over HTTP that knows the file's size once a read was answered. */
export type HttpRangeReader = RangeReader & {
  /** The file's size in bytes; infinite before the first answer. */
  readonly size: () => number;
};

/** The total of a `206` from its `Content-Range: bytes a-b/total`. */
const totalOf = (range: string | null) => Number(range?.split('/')[1] ?? Number.NaN);

/**
 * Reads byte ranges of a file served over HTTP; nothing past its end. A server may answer a range
 * with less than asked (the app's media scheme sends at most 16 MB): the rest is asked for again.
 * The file's size, learnt from the first answer, keeps every later read within the file, so a
 * read at its end costs no request. `headers` are sent with every request, as they are then.
 */
export function httpRangeReader(
  url: string,
  headers: () => Record<string, string> = () => ({}),
): HttpRangeReader {
  let size = Number.POSITIVE_INFINITY;
  const read: RangeReader = async (offset, length) => {
    const parts: Uint8Array[] = [];
    let at = offset;
    while (at < Math.min(offset + length, size)) {
      const end = Math.min(offset + length, size);
      const response = await fetch(url, {
        headers: { ...headers(), Range: `bytes=${at}-${end - 1}` },
      });
      if (response.status === 416) {
        // From the end of the file on there is nothing.
        size = Math.min(size, totalOf(response.headers.get('content-range')) || at);
        break;
      }
      if (response.status !== 206 && response.status !== 200) {
        throw new Error(`${url}: HTTP ${response.status}`);
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (response.status === 200) {
        // The whole file: the server ignored the range.
        size = bytes.length;
        return bytes.subarray(offset, Math.min(offset + length, size));
      }
      const total = totalOf(response.headers.get('content-range'));
      if (Number.isFinite(total)) {
        size = total;
      }
      if (bytes.length === 0) {
        break;
      }
      parts.push(bytes);
      at += bytes.length;
    }
    if (parts.length === 1) {
      return parts[0] as Uint8Array;
    }
    const joined = new Uint8Array(at - offset);
    parts.reduce((position, part) => {
      joined.set(part, position);
      return position + part.length;
    }, 0);
    return joined;
  };
  return Object.assign(read, { size: () => size });
}

/** The file's top-level boxes, from their headers alone: the media data is never read. */
async function topLevelBoxes(
  read: RangeReader,
): Promise<{ type: string; offset: number; size: number }[]> {
  const boxes: { type: string; offset: number; size: number }[] = [];
  for (let offset = 0; ; ) {
    const header = await read(offset, 16);
    if (header.length < 8) {
      return boxes;
    }
    const view = new DataView(header.buffer, header.byteOffset, header.length);
    const type = String.fromCharCode(...header.subarray(4, 8));
    let size = view.getUint32(0);
    if (size === 1) {
      size = Number(view.getBigUint64(8));
    }
    if (size === 0) {
      // To the end of the file: nothing after it.
      boxes.push({ type, offset, size: Number.POSITIVE_INFINITY });
      return boxes;
    }
    if (size < 8) {
      throw new Error(`Broken box "${type}" at ${offset}`);
    }
    boxes.push({ type, offset, size });
    if (type === 'moov') {
      // ftyp precedes moov in ISO BMFF; nothing after moov is needed to read its sample table
      // (a fragmented MP4 can have hundreds of moof/mdat boxes after moov).
      return boxes;
    }
    offset += size;
  }
}

/** The configuration record of a sample entry, as WebCodecs takes it: the box without its header. */
function descriptionOf(entry: Record<string, unknown>): Uint8Array | undefined {
  const box = (entry.avcC ?? entry.hvcC ?? entry.av1C ?? entry.vpcC) as
    | { write(stream: DataStream): void }
    | undefined;
  if (!box) {
    return undefined;
  }
  const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
  box.write(stream);
  return new Uint8Array(stream.buffer, 8);
}

type Point = { readonly x: number; readonly y: number };
/** Chromaticity steps of 0.00002 and luminance steps of 0.0001 cd/m², as ST 2086 counts them. */
const xy = (point: Point | undefined): [number, number] => [
  (point?.x ?? 0) / 50_000,
  (point?.y ?? 0) / 50_000,
];

/**
 * The mastering display of a sample entry: an `mdcv` box (ISO/IEC 23001-8; green, blue, red) or,
 * in VP9's binding, an `SmDm` box (red, green, blue in 0.16 fixed point, luminance in 24.8 and 18.14).
 */
function masteringOf(entry: Record<string, unknown>): MasteringDisplay | undefined {
  const mdcv = entry.mdcv as
    | {
        display_primaries?: Point[];
        white_point?: Point;
        max_display_mastering_luminance?: number;
        min_display_mastering_luminance?: number;
      }
    | undefined;
  if (mdcv?.display_primaries && mdcv.max_display_mastering_luminance !== undefined) {
    const [green, blue, red] = mdcv.display_primaries;
    return {
      red: xy(red),
      green: xy(green),
      blue: xy(blue),
      white: xy(mdcv.white_point),
      maxLuminance: mdcv.max_display_mastering_luminance / 10_000,
      minLuminance: (mdcv.min_display_mastering_luminance ?? 0) / 10_000,
    };
  }
  const smdm = entry.SmDm as Record<string, number> | undefined;
  if (smdm?.luminanceMax !== undefined) {
    const point = (x: string, y: string): [number, number] => [
      (smdm[x] ?? 0) / 65_536,
      (smdm[y] ?? 0) / 65_536,
    ];
    return {
      red: point('primaryRChromaticity_x', 'primaryRChromaticity_y'),
      green: point('primaryGChromaticity_x', 'primaryGChromaticity_y'),
      blue: point('primaryBChromaticity_x', 'primaryBChromaticity_y'),
      white: point('whitePointChromaticity_x', 'whitePointChromaticity_y'),
      maxLuminance: smdm.luminanceMax / 256,
      minLuminance: (smdm.luminanceMin ?? 0) / 16_384,
    };
  }
  return undefined;
}

/** The light levels of a sample entry: its `clli` box, or `CoLL` in VP9's binding. */
function contentLightOf(entry: Record<string, unknown>): ContentLight | undefined {
  const clli = entry.clli as
    | { max_content_light_level?: number; max_pic_average_light_level?: number }
    | undefined;
  if (clli?.max_content_light_level !== undefined) {
    return { maxCll: clli.max_content_light_level, maxFall: clli.max_pic_average_light_level ?? 0 };
  }
  const coll = entry.CoLL as { maxCLL?: number; maxFALL?: number } | undefined;
  return coll?.maxCLL === undefined
    ? undefined
    : { maxCll: coll.maxCLL, maxFall: coll.maxFALL ?? 0 };
}

/** The colour of a sample entry: its `colr` box of type nclx, else the fields of its `vpcC`. */
function colourOf(entry: Record<string, unknown>): VideoColour | undefined {
  const colr = entry.colr as
    | {
        colour_type?: string;
        colour_primaries?: number;
        transfer_characteristics?: number;
        matrix_coefficients?: number;
        full_range_flag?: number;
      }
    | undefined;
  if (colr?.colour_type === 'nclx' && colr.transfer_characteristics !== undefined) {
    return {
      primaries: colr.colour_primaries ?? 2,
      transfer: colr.transfer_characteristics,
      matrix: colr.matrix_coefficients ?? 2,
      fullRange: colr.full_range_flag === 1,
    };
  }
  const vpcc = entry.vpcC as
    | {
        colourPrimaries?: number;
        transferCharacteristics?: number;
        matrixCoefficients?: number;
        videoFullRangeFlag?: number;
      }
    | undefined;
  if (vpcc?.transferCharacteristics !== undefined) {
    return {
      primaries: vpcc.colourPrimaries ?? 2,
      transfer: vpcc.transferCharacteristics,
      matrix: vpcc.matrixCoefficients ?? 2,
      fullRange: vpcc.videoFullRangeFlag === 1,
    };
  }
  return undefined;
}

/**
 * Reads the index of the first video track: only `ftyp` and `moov` are fetched, wherever `moov`
 * lies. Sample offsets are positions in the file, so the samples are then read by range.
 */
export async function readVideoIndex(read: RangeReader): Promise<VideoIndex> {
  const boxes = await topLevelBoxes(read);
  const moov = boxes.find((box) => box.type === 'moov');
  if (!moov) {
    throw new Error('The video has no sample table (moov)');
  }
  const parts = await Promise.all(
    boxes
      .filter((box) => box.type === 'ftyp' || box.type === 'moov')
      .map((box) => read(box.offset, box.size)),
  );
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((at, part) => {
    joined.set(part, at);
    return at + part.length;
  }, 0);

  const file = createFile();
  let ready = false;
  file.onReady = () => {
    ready = true;
  };
  file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(joined.buffer, 0));
  file.flush();
  const info = file.getInfo();
  const track = info.videoTracks[0];
  if (!ready || !track) {
    throw new Error('The video has no video track');
  }
  const samples = file.getTrackById(track.id).samples ?? [];
  const firstShown = Math.min(...samples.slice(0, 64).map((sample) => sample.cts));
  const offsets = new Float64Array(samples.length);
  const sizes = new Uint32Array(samples.length);
  const times = new Float64Array(samples.length);
  const keyframes = new Uint8Array(samples.length);
  samples.forEach((sample, i) => {
    offsets[i] = sample.offset;
    sizes[i] = sample.size;
    times[i] = (sample.cts - firstShown) / sample.timescale;
    keyframes[i] = sample.is_sync ? 1 : 0;
  });
  const entry = samples[0]?.description as unknown as Record<string, unknown> | undefined;
  return {
    codec: track.codec,
    width: track.video?.width ?? track.track_width,
    height: track.video?.height ?? track.track_height,
    description: entry ? descriptionOf(entry) : undefined,
    colour: entry ? colourOf(entry) : undefined,
    mastering: entry ? masteringOf(entry) : undefined,
    contentLight: entry ? contentLightOf(entry) : undefined,
    offsets,
    sizes,
    times,
    keyframes,
  };
}
