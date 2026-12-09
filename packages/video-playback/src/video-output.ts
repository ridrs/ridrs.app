// SPDX-License-Identifier: AGPL-3.0-or-later

/** What the app state `world.video-view` says about the native layer (ADR 0144); undefined without a provider. */
export type VideoViewStatus =
  | { readonly status: 'unavailable'; readonly reason: string }
  | { readonly status: 'idle' }
  | { readonly status: 'shown'; readonly frames: number }
  | { readonly status: 'failed'; readonly reason: string };

/**
 * Where the video world shows its video (ADR 0144): in its canvas, or by the native layer while
 * that shows it. A layer that failed is told once and not used again for this video.
 */
export class VideoOutput {
  private shown = false;
  private gaveUp = false;

  constructor(private readonly failed: (reason: string) => void) {}

  /** The layer's latest status. */
  view(status: VideoViewStatus | undefined): void {
    if (this.gaveUp) {
      return;
    }
    if (status?.status === 'failed') {
      this.gaveUp = true;
      this.shown = false;
      this.failed(status.reason);
      return;
    }
    this.shown = status?.status === 'shown';
  }

  get output(): 'canvas' | 'layer' {
    return this.shown ? 'layer' : 'canvas';
  }
}
