// SPDX-License-Identifier: AGPL-3.0-or-later

import { warmVideo } from './prepare-video.ts';
import type { ContentLight, MasteringDisplay, VideoColour } from './video-index.ts';
import type { SampleReader, VideoSample, VideoSource } from './video-source.ts';

/**
 * A video read and demuxed in a worker, used on the render thread (plan video-streaming, phase 1):
 * the worker opens the file, keeps it read ahead and answers for keyframes and batches of
 * samples; the render thread never reads the file. A batch's sample data travels as one
 * transferred buffer, not copied.
 */

/** What a channel end needs: a worker, the worker's global scope, or a `MessagePort`. */
export interface Port {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
}

/** What the worker tells of the read-ahead, with every batch. */
export interface ReadAheadState {
  /** Bytes held contiguously ahead of the last read. */
  readonly bytesAhead: number;
  /** Bytes held now. */
  readonly held: number;
}

type Request =
  | { readonly kind: 'prepare'; readonly url: string; readonly start: number }
  | { readonly kind: 'open'; readonly url: string }
  | { readonly kind: 'keyframe'; readonly id: number; readonly time: number }
  | { readonly kind: 'samples'; readonly reader: number; readonly keyframe: number }
  | { readonly kind: 'next'; readonly id: number; readonly reader: number }
  | { readonly kind: 'release'; readonly reader: number };

interface Opened {
  readonly codec: string;
  readonly width: number;
  readonly height: number;
  readonly description?: Uint8Array;
  readonly colour?: VideoColour;
  readonly mastering?: MasteringDisplay;
  readonly contentLight?: ContentLight;
}

type Reply =
  | { readonly kind: 'prepared' }
  | { readonly kind: 'opened'; readonly video: Opened }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'keyframe'; readonly id: number; readonly keyframe: number }
  | {
      readonly kind: 'batch';
      readonly id: number;
      readonly times: Float64Array;
      readonly keys: Uint8Array;
      readonly sizes: Uint32Array;
      readonly data: ArrayBuffer;
      readonly state: ReadAheadState;
    }
  | { readonly kind: 'error'; readonly id: number; readonly message: string };

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The worker's end: opens the video `open` gives for the URL it is asked to open and answers
 * requests until the port goes away. `state` tells how far the file is read ahead.
 */
export function serveVideo(
  port: Port,
  open: (url: string) => Promise<VideoSource>,
  state: () => ReadAheadState,
): void {
  let video: Promise<VideoSource> | undefined;
  const readers = new Map<number, SampleReader>();
  const reply = (message: Reply, transfer: Transferable[] = []) =>
    port.postMessage(message, transfer);
  port.onmessage = ({ data }: MessageEvent<Request>) => {
    switch (data.kind) {
      case 'prepare':
        warmVideo(data.url, data.start).then(
          () => reply({ kind: 'prepared' }),
          (error: unknown) => reply({ kind: 'failed', message: messageOf(error) }),
        );
        return;
      case 'open': {
        video = open(data.url);
        video.then(
          ({ codec, width, height, description, colour, mastering, contentLight }) =>
            reply({
              kind: 'opened',
              video: {
                codec,
                width,
                height,
                ...(description ? { description } : {}),
                ...(colour ? { colour } : {}),
                ...(mastering ? { mastering } : {}),
                ...(contentLight ? { contentLight } : {}),
              },
            }),
          (error: unknown) => reply({ kind: 'failed', message: messageOf(error) }),
        );
        return;
      }
      case 'keyframe': {
        const { id, time } = data;
        video
          ?.then(async (opened) =>
            reply({ kind: 'keyframe', id, keyframe: await opened.keyframeAt(time) }),
          )
          .catch((error: unknown) => reply({ kind: 'error', id, message: messageOf(error) }));
        return;
      }
      case 'samples': {
        const { reader, keyframe } = data;
        let samples: SampleReader | undefined;
        readers.set(reader, async () => {
          samples ??= (await (video as Promise<VideoSource>)).samplesFrom(keyframe);
          return samples();
        });
        return;
      }
      case 'next': {
        const { id, reader } = data;
        const samples = readers.get(reader);
        if (!samples) {
          reply({ kind: 'error', id, message: `No reader ${reader}` });
          return;
        }
        samples().then(
          (batch) => {
            const total = batch.reduce((sum, sample) => sum + sample.data.length, 0);
            const data = new Uint8Array(total);
            let at = 0;
            for (const sample of batch) {
              data.set(sample.data, at);
              at += sample.data.length;
            }
            const times = Float64Array.from(batch, (sample) => sample.time);
            const keys = Uint8Array.from(batch, (sample) => (sample.key ? 1 : 0));
            const sizes = Uint32Array.from(batch, (sample) => sample.data.length);
            reply({ kind: 'batch', id, times, keys, sizes, data: data.buffer, state: state() }, [
              data.buffer,
              times.buffer,
              keys.buffer,
              sizes.buffer,
            ]);
          },
          (error: unknown) => reply({ kind: 'error', id, message: messageOf(error) }),
        );
        return;
      }
      case 'release':
        readers.delete(data.reader);
        return;
    }
  };
}

/** Warm the native cache in the worker. Only completion or failure crosses back. */
export async function prepareRemoteVideo(
  port: Port,
  url: string,
  start: number,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) return;
  let stop: () => void = () => undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      stop = resolve;
      signal?.addEventListener('abort', stop, { once: true });
      port.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.kind === 'prepared') resolve();
        if (data.kind === 'failed') reject(new Error(data.message));
      };
      port.postMessage({ kind: 'prepare', url, start } satisfies Request);
    });
  } finally {
    port.onmessage = null;
    signal?.removeEventListener('abort', stop);
  }
}

/** A video read in a worker, for the render thread; `readAhead` is what the worker said last. */
export interface RemoteVideo extends VideoSource {
  readonly readAhead: ReadAheadState;
  /** Stops listening to the worker and lets `onClose` end it. */
  close(): void;
}

/** The render thread's end: opens `url` in the worker behind `port`; `onClose` ends the worker. */
export function openRemoteVideo(
  port: Port,
  url: string,
  onClose: () => void = () => undefined,
): Promise<RemoteVideo> {
  let next = 0;
  /** The next request's id. */
  const nextId = () => {
    next += 1;
    return next;
  };
  const pending = new Map<
    number,
    { resolve: (reply: Reply) => void; reject: (error: Error) => void }
  >();
  let state: ReadAheadState = { bytesAhead: 0, held: 0 };
  const ask = (request: Request & { readonly id: number }): Promise<Reply> =>
    new Promise((resolve, reject) => {
      pending.set(request.id, { resolve, reject });
      port.postMessage(request);
    });
  return new Promise((resolveOpen, rejectOpen) => {
    port.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.kind === 'opened') {
        const { video } = data;
        resolveOpen({
          ...video,
          get readAhead() {
            return state;
          },
          close: () => {
            port.onmessage = null;
            for (const { reject } of pending.values()) {
              reject(new Error('The video was closed'));
            }
            pending.clear();
            onClose();
          },
          keyframeAt: async (time) => {
            const reply = await ask({ kind: 'keyframe', id: nextId(), time });
            return reply.kind === 'keyframe' ? reply.keyframe : 0;
          },
          samplesFrom: (keyframe): SampleReader => {
            const reader = nextId();
            port.postMessage({ kind: 'samples', reader, keyframe } satisfies Request);
            return async () => {
              const reply = await ask({ kind: 'next', id: nextId(), reader });
              if (reply.kind !== 'batch') {
                return [];
              }
              state = reply.state;
              const samples: VideoSample[] = [];
              const data = new Uint8Array(reply.data);
              let at = 0;
              reply.times.forEach((time, i) => {
                const size = reply.sizes[i] ?? 0;
                samples.push({
                  data: data.subarray(at, at + size),
                  time,
                  key: reply.keys[i] === 1,
                });
                at += size;
              });
              if (samples.length === 0) {
                port.postMessage({ kind: 'release', reader } satisfies Request);
              }
              return samples;
            };
          },
        });
        return;
      }
      if (data.kind === 'failed') {
        onClose();
        rejectOpen(new Error(data.message));
        return;
      }
      if (data.kind === 'prepared') return;
      const waiting = pending.get(data.id);
      pending.delete(data.id);
      if (data.kind === 'error') {
        waiting?.reject(new Error(data.message));
      } else {
        waiting?.resolve(data);
      }
    };
    port.postMessage({ kind: 'open', url } satisfies Request);
  });
}
