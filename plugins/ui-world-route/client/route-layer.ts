// SPDX-License-Identifier: AGPL-3.0-or-later

import { routeVideoTimeAt } from '@ridrs/ride';
import {
  buildTimetable,
  NativeVideoFeed,
  type SampleBatch,
  type Timetable,
  type VideoSource,
  type VideoViewStatus,
} from '@ridrs/video-playback';
import { ROUTE_VIDEOS, shownAt, type VideoWindow, videosToOpen } from './route-videos.ts';

/**
 * The native video layer in the route world (ADR 0158): the layer below the page that the video
 * world shows its video by on the Mac (ADR 0144), here for the videos along a route. There is one
 * layer; this decides which video it is opened with, what it is fed and when the page shows it.
 */

export const ROUTE_LAYER = Object.freeze({
  /**
   * m before a cut to another video within which the canvas draws the video as well: at the cut
   * it holds the picture until the layer shows the next video.
   */
  handover: 100,
  /** ms between the physics' samples: the timetable asks the video time at each (ADR 0144). */
  step: 10,
});

/** The native layer as the route world sees it: the services `world.video-view.*`. */
export interface RouteLayerPort {
  /** Opens the layer with a video; a layer open with another one is closed first. */
  open(source: VideoSource): Promise<unknown>;
  samples(batch: SampleBatch): Promise<unknown>;
  flush(): Promise<unknown>;
  timetable(table: Timetable): Promise<unknown>;
  close(): Promise<unknown>;
}

/** Where the route world shows the piece of a video at the rider's distance. */
export interface RouteLayerOutput {
  /** The layer shows it: the road fades out above it and the canvas shows nothing. */
  readonly layer: boolean;
  /** The canvas decodes and draws it: where the layer does not show it, and before a cut. */
  readonly canvas: boolean;
}

/** The video a piece belongs to: the pieces of one stretch's video share the layer. */
export function videoOf(window: VideoWindow): string {
  return `${window.placed.stretch.offer}@${window.placed.stretch.from.toFixed(0)}:${window.placed.video.videoUrl}`;
}

/**
 * The second of the piece's video at `distance` m of the route: before the piece its first second,
 * beyond it its last, as the layer holds them.
 */
export function pieceTimeAt(window: VideoWindow, distance: number): number {
  const { piece, placed } = window;
  const at = Math.min(Math.max(distance, piece.from), piece.to - 1e-6);
  return routeVideoTimeAt(placed.onRoute, at) ?? piece.timeFrom;
}

/**
 * The layer of one ride in the route world. Every frame it follows the piece the rider is in, or
 * else the next piece ahead that is opened: the layer is opened with that piece's video and fed
 * from the second the rider will see first. It changes to another video only where nobody sees
 * it: at a cut, where the canvas holds the picture, or once the road has faded in above it. A
 * layer that fails is told once and not used again in this ride.
 */
export class RouteVideoLayer {
  private status: VideoViewStatus | undefined;
  private gaveUp = false;
  private disposed = false;
  /** The video the layer is opened with, and the piece of it that is fed. */
  private video: string | undefined;
  private target: VideoWindow | undefined;
  /** The reader of the piece that is fed. */
  private source: VideoSource | undefined;
  private feed: NativeVideoFeed | undefined;
  /** Whether the statuses are of the video opened: from its open on, not before. */
  private armed = false;
  /** Includes an open still awaiting a reply. Only its owner may issue a close. */
  private attached = false;
  private shown = false;
  /** Since when (ms) the road is shown at the rider's distance. */
  private roadSince: number | undefined;
  /** The calls to open and close the layer, one after the other. */
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly port: RouteLayerPort,
    private readonly failed: (reason: string) => void,
  ) {}

  /** The layer's latest status, from the app state `world.video-view`; undefined without a provider. */
  view(status: VideoViewStatus | undefined): void {
    this.status = status;
    if (this.gaveUp || this.disposed) return;
    if (status?.status === 'failed') {
      this.giveUp(status.reason);
      return;
    }
    this.shown = this.armed && status?.status === 'shown';
  }

  /** Whether the layer is open: the page is transparent above it. */
  get open(): boolean {
    return this.video !== undefined;
  }

  /** One frame of the render clock: the rider at `distance` m and `speed` m/s at `time` ms. */
  frame(
    windows: readonly VideoWindow[],
    distance: number,
    speed: number,
    time: number,
    sourceOf: (window: VideoWindow) => VideoSource | undefined,
  ): RouteLayerOutput {
    const now = shownAt(windows, distance);
    if (now.showing === 'road') this.roadSince ??= time;
    else this.roadSince = undefined;
    const available =
      !this.gaveUp &&
      !this.disposed &&
      this.status !== undefined &&
      this.status.status !== 'unavailable';
    // Nobody sees the layer change: a video is shown (by the canvas at a cut), or the road again.
    const unseen =
      now.showing === 'video' ||
      !this.open ||
      time - (this.roadSince ?? time) >= ROUTE_VIDEOS.fade * 1000;
    if (available && unseen) {
      const ahead = videosToOpen(windows, distance, speed).find(
        ({ piece }) => piece.from > distance,
      );
      this.follow(now.showing === 'video' ? now.window : ahead, sourceOf);
    }
    if (this.target) this.feed?.show(pieceTimeAt(this.target, distance));
    if (now.showing === 'road') return { layer: false, canvas: false };
    const layer = this.shown && this.target === now.window;
    const { piece } = now.window;
    const cut = windows.some(
      (other) =>
        other !== now.window &&
        videoOf(other) !== videoOf(now.window) &&
        Math.abs(other.piece.from - piece.to) < 1,
    );
    const handover = layer && cut && piece.to - distance <= ROUTE_LAYER.handover;
    return { layer, canvas: !layer || handover };
  }

  /**
   * The timetable of the piece the layer is fed, from the display time `from` to `to` (ms), sent
   * to the layer; none while no layer is fed. `distanceAt` gives the presented distance at a time.
   */
  timetable(distanceAt: (time: number) => number, from: number, to: number): Timetable | undefined {
    const target = this.target;
    if (!target || !this.feed) return undefined;
    const table = buildTimetable(
      (time) => pieceTimeAt(target, distanceAt(time)),
      from,
      to,
      ROUTE_LAYER.step,
    );
    void this.port.timetable(table).catch(this.fail);
    return table;
  }

  /** Resolves once the calls and reads started so far are done. */
  async settled(): Promise<void> {
    await this.chain;
    await this.feed?.settled();
  }

  /** The ride's end: the layer is closed. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.dropFeed();
    this.video = undefined;
    this.target = undefined;
    this.source = undefined;
    // Submit the release before the next route can submit its open. The provider
    // serialises native window changes across different instances of this class.
    const closing = this.release().catch(() => undefined);
    this.chain = Promise.all([this.chain, closing]).then(() => undefined);
  }

  private async release(): Promise<void> {
    if (!this.attached) return;
    this.attached = false;
    await this.port.close();
  }

  private follow(
    target: VideoWindow | undefined,
    sourceOf: (window: VideoWindow) => VideoSource | undefined,
  ): void {
    if (target === undefined) {
      this.closeLayer();
      return;
    }
    if (target === this.target) return;
    // Not read yet: the layer keeps what it has, and the canvas shows the piece meanwhile.
    const source = sourceOf(target);
    if (!source) return;
    const video = videoOf(target);
    if (video !== this.video) {
      this.openLayer(target, source);
      return;
    }
    // Another piece of the same video, read by a reader of its own: the layer is flushed and fed
    // from that reader, from the keyframe before the piece's first second.
    this.target = target;
    if (source !== this.source) {
      this.source = source;
      if (this.feed) {
        this.feed.close();
        void this.port.flush().catch(this.fail);
        this.feed = this.feedOf(source);
      }
    }
  }

  /** The piece the layer is fed: its reader must stay open while it is. */
  get piece(): string | undefined {
    return this.target?.key;
  }

  private feedOf(source: VideoSource): NativeVideoFeed {
    return new NativeVideoFeed(source, {
      samples: (batch) => void this.port.samples(batch).catch(this.fail),
      flush: () => void this.port.flush().catch(this.fail),
    });
  }

  private openLayer(target: VideoWindow, source: VideoSource): void {
    const replaced = this.open;
    this.dropFeed();
    const video = videoOf(target);
    this.video = video;
    this.target = target;
    this.source = source;
    this.chain = this.chain
      .then(async () => {
        if (replaced) await this.release();
        if (this.video !== video) return;
        this.attached = true;
        await this.port.open(source);
        if (this.video !== video || !this.source) return;
        this.armed = true;
        this.feed = this.feedOf(this.source);
      })
      .catch(this.fail);
  }

  private closeLayer(): void {
    if (!this.open) return;
    this.dropFeed();
    this.video = undefined;
    this.target = undefined;
    this.source = undefined;
    this.chain = this.chain
      .then(() => this.release())
      .then(
        () => undefined,
        () => undefined,
      );
  }

  private dropFeed(): void {
    this.feed?.close();
    this.feed = undefined;
    this.armed = false;
    this.shown = false;
  }

  private readonly fail = (error: unknown): void => {
    if (!this.gaveUp && !this.disposed) this.giveUp(String(error));
  };

  private giveUp(reason: string): void {
    this.gaveUp = true;
    this.closeLayer();
    this.failed(reason);
  }
}
