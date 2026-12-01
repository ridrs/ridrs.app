// SPDX-License-Identifier: AGPL-3.0-or-later

import type { MediaPlace, MediaPlaces } from '@ridrs/contracts';

const DEVICE: MediaPlace = { path: '/device/media', external: false, connected: true };

/**
 * `storage.media-places` for the scenarios of ADR 0131: a place in memory whose move ends at once,
 * fails, or stops halfway until told to go on or cancelled.
 */
export class TestMediaPlaces {
  place: MediaPlace = DEVICE;
  /** What the folder dialog answers; `undefined` when the rider cancels it. */
  folder: string | undefined;
  refusal: string | undefined;
  failure: string | undefined;
  stopHalfway = false;
  paused = false;
  private release: (() => void) | undefined;

  readonly places: MediaPlaces = {
    read: async () => this.place,
    choose: async () => {
      if (this.folder === undefined) return false;
      if (this.refusal) throw new Error(this.refusal);
      this.place = { path: this.folder, external: true, connected: true, rest: 'waiting' };
      return true;
    },
    useDevice: async () => {
      this.place = { ...DEVICE, rest: 'waiting' };
    },
    move: async (progress, signal) => {
      this.place = { ...this.place, rest: 'waiting' };
      if (this.failure) throw new Error(this.failure);
      if (this.stopHalfway) {
        progress(0.5);
        await new Promise<void>((done) => {
          this.release = done;
          signal.addEventListener('abort', () => done(), { once: true });
        });
      }
      if (signal.aborted) {
        this.place = { ...this.place, rest: 'stopped' };
        return false;
      }
      progress(1);
      const { rest: _, ...moved } = this.place;
      this.place = moved;
      return true;
    },
    pause: async (paused) => {
      this.paused = paused;
    },
  };

  /** Goes on with a move it stopped, and with every later one at once. */
  goOn(): void {
    this.stopHalfway = false;
    this.release?.();
    this.release = undefined;
  }
}
