// SPDX-License-Identifier: AGPL-3.0-or-later

export const PACING = Object.freeze({
  /** s of video the shown picture may lag the wanted time before the render frame counts as stalled. */
  stallLag: 0.1,
});

/** How the video world drew over a stretch of render frames (plan video-streaming, phase 2). */
export interface PacingSummary {
  /** Wall time the summary covers (s). */
  readonly seconds: number;
  readonly renderFps: number;
  /** Intervals between render frames (ms). */
  readonly intervalMedian: number;
  readonly intervalP99: number;
  readonly intervalMax: number;
  /** Different video frames drawn per second. */
  readonly picturesPerSecond: number;
  /** Stretches in which the picture lagged the rider, their total and longest wall time (ms). */
  readonly stalls: number;
  readonly stallMs: number;
  readonly longestStallMs: number;
  /** The most the picture lagged the wanted video time (s). */
  readonly worstLag: number;
}

const quantile = (sorted: readonly number[], q: number) =>
  sorted[Math.floor(q * (sorted.length - 1))] ?? 0;

/**
 * Measures the video world's render frames: how evenly they came, how many different pictures
 * they showed and where the picture lagged the rider (a stall: the frame for the wanted time was
 * not decoded yet). Only frames while the rider rolls count for stalls.
 */
export class FramePacing {
  private from: number | undefined;
  private last: number | undefined;
  private intervals: number[] = [];
  private frames = 0;
  private pictures = 0;
  private lastPicture: number | undefined;
  private stallFrom: number | undefined;
  private stallList: number[] = [];
  private worstLag = 0;

  /**
   * One render frame at `time` (ms) that wanted the video at `wanted` (s) and shows the picture at
   * `picture` (s; none yet); `rolling` while the rider moves.
   */
  frame(time: number, wanted: number, picture: number | undefined, rolling: boolean): void {
    this.from ??= time;
    if (this.last !== undefined) {
      this.intervals.push(time - this.last);
    }
    this.last = time;
    this.frames += 1;
    if (picture !== undefined && picture !== this.lastPicture) {
      this.pictures += 1;
      this.lastPicture = picture;
    }
    const lag = picture === undefined ? Number.POSITIVE_INFINITY : wanted - picture;
    const stalled = rolling && lag > PACING.stallLag;
    if (stalled) {
      this.worstLag = Math.max(this.worstLag, Number.isFinite(lag) ? lag : 0);
      this.stallFrom ??= time;
    } else if (this.stallFrom !== undefined) {
      this.stallList.push(time - this.stallFrom);
      this.stallFrom = undefined;
    }
  }

  /** The summary since the last one, or none without two frames; starts the next stretch. */
  take(): PacingSummary | undefined {
    const { from, last } = this;
    if (from === undefined || last === undefined || last <= from) {
      return undefined;
    }
    const stalls = [...this.stallList];
    if (this.stallFrom !== undefined) {
      stalls.push(last - this.stallFrom);
    }
    const sorted = [...this.intervals].sort((a, b) => a - b);
    const seconds = (last - from) / 1000;
    const summary: PacingSummary = {
      seconds,
      renderFps: this.intervals.length / seconds,
      intervalMedian: quantile(sorted, 0.5),
      intervalP99: quantile(sorted, 0.99),
      intervalMax: sorted.at(-1) ?? 0,
      picturesPerSecond: this.pictures / seconds,
      stalls: stalls.length,
      stallMs: stalls.reduce((sum, ms) => sum + ms, 0),
      longestStallMs: Math.max(0, ...stalls),
      worstLag: this.worstLag,
    };
    this.from = last;
    this.intervals = [];
    this.frames = 0;
    this.pictures = 0;
    this.stallList = [];
    this.stallFrom = this.stallFrom === undefined ? undefined : last;
    this.worstLag = 0;
    return summary;
  }
}

/** One line for the log. */
export function describePacing(summary: PacingSummary): string {
  const ms = (value: number) => `${Math.round(value)} ms`;
  return [
    `${summary.renderFps.toFixed(1)} render fps (median ${ms(summary.intervalMedian)}, p99 ${ms(summary.intervalP99)}, max ${ms(summary.intervalMax)})`,
    `${summary.picturesPerSecond.toFixed(1)} pictures/s`,
    `${summary.stalls} stalls (${ms(summary.stallMs)}, longest ${ms(summary.longestStallMs)}, lag up to ${summary.worstLag.toFixed(2)} s)`,
  ].join(', ');
}
