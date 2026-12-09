// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RoadWindowStatus, RoadWindowTimetable } from '@ridrs/contracts';
import type { Track } from '@ridrs/ride';
import { buildTimetable } from '@ridrs/video-playback';

/**
 * The road window (ADR 0162): a second window of the app with the road in 3D at the rider's
 * distance, beside the video. G opens and closes it; the route world sends it the route's line
 * once and, with every physics batch, the distance over the display's time as far as the
 * presented state is known, as it does for the native video layer (ADR 0158).
 */

export const ROAD_WINDOW = Object.freeze({
  /** The key that opens and closes it, either case. */
  key: 'g',
  /** ms between the presented distances the timetable asks for. */
  step: 10,
});

/** The services `world.road-window.*` as the route world sees them. */
export interface RoadWindowPort {
  open(request: { title: string; points: [number, number, number][]; terrain?: string }): Promise<unknown>;
  timetable(table: RoadWindowTimetable): Promise<unknown>;
  close(): Promise<unknown>;
}

/** Where a typed G is text, not the road window's. */
function isTextEntry(target: EventTarget | null): boolean {
  return (
    (typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement) ||
    (typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement && target.type !== 'button') ||
    (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement && target.isContentEditable)
  );
}

/** Whether a key press is G for the road window: no modifier, not typed into a field. */
export function isRoadWindowKey(event: {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly defaultPrevented: boolean;
  readonly target: EventTarget | null;
}): boolean {
  return (
    event.key.toLowerCase() === ROAD_WINDOW.key &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.defaultPrevented &&
    !isTextEntry(event.target)
  );
}

/** The road window of one ride in the route world. */
export class RoadWindowLink {
  private status: RoadWindowStatus | undefined;
  /** Asked to open and not yet closed: the timetables go out. */
  private wanted = false;
  private disposed = false;

  constructor(
    private readonly port: RoadWindowPort,
    private readonly route: { readonly title: string; readonly track: Track; readonly terrainUrl?: string },
    private readonly failed: (error: unknown) => void,
  ) {}

  /** The window's latest status, from the app state `world.road-window`; none without a provider. */
  view(status: RoadWindowStatus | undefined): void {
    this.status = status;
    // Closed by the rider with the window's own button.
    if (status?.status === 'closed') this.wanted = false;
  }

  /** Whether the route world sends it timetables. */
  get open(): boolean {
    return this.wanted;
  }

  /** G: opens the window where the app has one and it is closed, else closes it. */
  toggle(): void {
    if (this.disposed || !this.status || this.status.status === 'unavailable') return;
    if (this.wanted || this.status.status === 'open') {
      this.close();
      return;
    }
    this.wanted = true;
    const points = this.route.track.points.map(
      ({ latitude, longitude, elevation }) => [latitude, longitude, elevation] as [number, number, number],
    );
    const terrain = this.route.terrainUrl;
    void this.port.open({ title: this.route.title, points, ...(terrain ? { terrain } : {}) }).catch((error: unknown) => {
      this.wanted = false;
      this.failed(error);
    });
  }

  /**
   * The rider's distance from the display time `from` to `to` (epoch ms), sent to the window while
   * it is open; none else. `distanceAt` gives the presented distance on the route at a time.
   */
  timetable(distanceAt: (time: number) => number, from: number, to: number): RoadWindowTimetable | undefined {
    if (!this.wanted || to < from) return undefined;
    const table = buildTimetable(distanceAt, from, to, ROAD_WINDOW.step);
    const sent: RoadWindowTimetable = {
      segments: table.segments.map(({ from: at, time, rate }) => ({ from: at, distance: time, rate })),
      to: table.to,
    };
    void this.port.timetable(sent).catch(this.failed);
    return sent;
  }

  /** Closes the window the route world opened. */
  close(): void {
    if (!this.wanted && this.status?.status !== 'open') return;
    this.wanted = false;
    void this.port.close().catch(this.failed);
  }

  /** The ride's end, or the world's: the window is closed. */
  dispose(): void {
    if (this.disposed) return;
    this.close();
    this.disposed = true;
  }
}
