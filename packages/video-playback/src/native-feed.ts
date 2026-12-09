// SPDX-License-Identifier: AGPL-3.0-or-later

import type { SampleReader, VideoSample, VideoSource } from './video-source.ts';

export const NATIVE_FEED = Object.freeze({
  /** Video seconds the layer holds ahead of the shown time. */
  aheadSeconds: 3,
  /** A shown time this far beyond the samples sent is a jump, not playback (s). */
  jumpSeconds: 1,
});

/** Samples for the native layer in one buffer, in decoding order (ADR 0144). */
export interface SampleBatch {
  /** s */
  readonly times: Float64Array;
  readonly keys: Uint8Array;
  readonly sizes: Uint32Array;
  readonly data: Uint8Array;
}

/** The native layer as the feed sees it. */
export interface VideoLayerPort {
  samples(batch: SampleBatch): void;
  flush(): void;
}

/** One batch of samples in one buffer. */
export function sampleBatch(samples: readonly VideoSample[]): SampleBatch {
  const sizes = Uint32Array.from(samples, ({ data }) => data.byteLength);
  const data = new Uint8Array(sizes.reduce((sum, size) => sum + size, 0));
  let at = 0;
  for (const sample of samples) {
    data.set(sample.data, at);
    at += sample.data.byteLength;
  }
  return {
    times: Float64Array.from(samples, ({ time }) => time),
    keys: Uint8Array.from(samples, ({ key }) => (key ? 1 : 0)),
    sizes,
    data,
  };
}

/**
 * Feeds the native layer (ADR 0144): the samples in decoding order from the keyframe at or before
 * the shown time, up to `aheadSeconds` of video ahead of it. A shown time before the first sample
 * sent, or more than `jumpSeconds` beyond the last, is a jump: the layer is flushed and fed again
 * from the keyframe at or before the new time.
 */
export class NativeVideoFeed {
  private wanted: number | undefined;
  /** The first and the last time sent since the last flush; undefined before the first. */
  private first: number | undefined;
  private last: number | undefined;
  private reader: SampleReader | undefined;
  private pending: VideoSample[] = [];
  private ended = false;
  /** Bumped by every jump: a read of an earlier feed is dropped. */
  private feed = 0;
  private pumping: Promise<void> | undefined;
  private closed = false;

  constructor(
    private readonly source: VideoSource,
    private readonly port: VideoLayerPort,
  ) {}

  /** The video time (s) shown now. */
  show(time: number): void {
    if (this.closed) {
      return;
    }
    const started = this.reader !== undefined || this.pumping !== undefined;
    const jumped =
      this.first !== undefined &&
      this.last !== undefined &&
      (time < this.first - 1e-9 || time > this.last + NATIVE_FEED.jumpSeconds);
    if (!started || jumped) {
      if (jumped) {
        this.port.flush();
      }
      this.feed += 1;
      this.reader = undefined;
      this.pending = [];
      this.ended = false;
      this.first = undefined;
      this.last = undefined;
      this.pumping = undefined;
    }
    this.wanted = time;
    this.pumping ??= this.pump(this.feed).finally(() => {
      this.pumping = undefined;
    });
  }

  /** Resolves once the reads started so far are sent. */
  async settled(): Promise<void> {
    while (this.pumping) {
      await this.pumping;
    }
  }

  close(): void {
    this.closed = true;
    this.feed += 1;
  }

  private async pump(feed: number): Promise<void> {
    if (this.reader === undefined) {
      const keyframe = await this.source.keyframeAt(this.wanted ?? 0);
      if (feed !== this.feed) {
        return;
      }
      this.reader = this.source.samplesFrom(keyframe);
    }
    const reader = this.reader;
    while (feed === this.feed && !this.closed) {
      const until = (this.wanted ?? 0) + NATIVE_FEED.aheadSeconds + 1e-9;
      let count = 0;
      while (count < this.pending.length && (this.pending[count]?.time ?? 0) <= until) {
        count += 1;
      }
      if (count > 0) {
        const sent = this.pending.splice(0, count);
        this.first ??= sent[0]?.time;
        this.last = sent.at(-1)?.time;
        this.port.samples(sampleBatch(sent));
      }
      if (this.pending.length > 0 || this.ended) {
        return;
      }
      const read = await reader();
      if (feed !== this.feed) {
        return;
      }
      if (read.length === 0) {
        this.ended = true;
      }
      this.pending.push(...read);
    }
  }
}
