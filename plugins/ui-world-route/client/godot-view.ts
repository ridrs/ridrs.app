// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GodotView, GodotViewTimetable } from '@ridrs/contracts';
import { buildTimetable } from '@ridrs/video-playback';

/**
 * The route's scenery drawn by Godot under the page (brief 22, ADR 0166): the route world starts
 * Godot's route scene with the route's files once the app says it can, and sends it the rider's
 * distance over the display's time with every physics batch, as it does for the road window
 * (ADR 0162). There is no other 3D renderer: without Godot the road is not drawn.
 */

/** ms between the presented distances the timetable asks for, as for the road window. */
export const GODOT_STEP_MS = 10;

/** The services `world.godot-view.*` as the route world sees them. */
export interface GodotViewPort {
  start(request: { scene: 'route'; files: { route: string; terrain?: string } }): Promise<unknown>;
  timetable(table: GodotViewTimetable): Promise<unknown>;
  stop(): Promise<unknown>;
}

/** What the route world shows of Godot: its picture, or what it says instead. */
export type GodotShown =
  | { readonly kind: 'missing' }
  | { readonly kind: 'starting' }
  | { readonly kind: 'shown' }
  | { readonly kind: 'failed'; readonly reason: string };

/** Godot's view of one ride in the route world. */
export class GodotLink {
  private started = false;
  private disposed = false;
  private shown: GodotShown = { kind: 'missing' };

  constructor(
    private readonly port: GodotViewPort,
    private readonly files: { readonly route: string; readonly terrain?: string; readonly world?: string },
    private readonly failed: (error: unknown) => void,
  ) {}

  /**
   * The view's latest state, from the app state `world.godot-view`; none without a provider.
   * Starts the route's scene the first time the view is idle. Says what the route world shows.
   */
  view(view: GodotView | undefined): GodotShown {
    if (!view || view.state === 'unavailable') {
      this.shown = { kind: 'missing' };
    } else if (view.state === 'idle') {
      if (!this.started && !this.disposed) this.start();
      // Stopped by someone else after it started: the road is not drawn any more.
      this.shown = this.started && this.shown.kind === 'shown' ? { kind: 'missing' } : { kind: 'starting' };
    } else if (view.state === 'starting') {
      this.shown = { kind: 'starting' };
    } else if (view.state === 'shown') {
      this.shown = { kind: 'shown' };
    } else {
      this.shown = { kind: 'failed', reason: view.reason };
    }
    return this.shown;
  }

  /** Whether Godot builds or shows the scene: the timetables go out. */
  get drawing(): boolean {
    return this.started && (this.shown.kind === 'starting' || this.shown.kind === 'shown');
  }

  private start(): void {
    this.started = true;
    const { route, terrain, world } = this.files;
    const files = { route, ...(terrain ? { terrain } : {}), ...(terrain && world ? { world } : {}) };
    void this.port.start({ scene: 'route', files }).catch((error: unknown) => {
      this.shown = { kind: 'failed', reason: String(error) };
      this.failed(error);
    });
  }

  /**
   * The rider's distance from the display time `from` to `to` (epoch ms), and the world's area in
   * the window, sent while Godot draws; none else. `distanceAt` gives the presented distance.
   */
  timetable(
    distanceAt: (time: number) => number,
    from: number,
    to: number,
    frame: GodotViewTimetable['frame'],
  ): GodotViewTimetable | undefined {
    if (!this.drawing || this.disposed || to < from) return undefined;
    const table = buildTimetable(distanceAt, from, to, GODOT_STEP_MS);
    const sent: GodotViewTimetable = {
      segments: table.segments.map(({ from: at, time, rate }) => ({ from: at, distance: time, rate })),
      to: table.to,
      frame,
    };
    void this.port.timetable(sent).catch(this.failed);
    return sent;
  }

  /** The ride's end, or the world's: Godot stops. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.started) void this.port.stop().catch(this.failed);
  }
}
