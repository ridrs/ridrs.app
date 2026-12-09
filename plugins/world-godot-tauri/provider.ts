// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GodotView, GodotViewTimetable } from '@ridrs/contracts';

/** The app's commands (apps/native/src-tauri/src/godot_view.rs). */
export type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/** What the app says about its Godot process. */
interface Status {
  readonly state: 'idle' | 'starting' | 'shown' | 'failed';
  readonly reason?: string;
}

/** Runs `callback` every `interval` ms until the returned function is called (`ctx.clock`). */
export type Every = (interval: number, callback: () => void) => () => void;

/** How often the provider asks while Godot starts or shows a scene: its picture is in or it stopped. */
export const STATUS_INTERVAL_MS = 500;

/**
 * `world.godot-view` in the Mac app (ADR 0166, after ADR 0100): the services call the app's
 * commands, and the state follows what the app says about its Godot process while one runs.
 */
export class GodotViewProvider {
  private scene: string | undefined;
  private cancel: (() => void) | undefined;

  constructor(
    private readonly invoke: Invoke,
    private readonly publish: (view: GodotView) => void,
    private readonly every: Every,
  ) {}

  /** `idle`, or `unavailable` with the reason: the app has no Godot here, or no project. */
  async mount(): Promise<void> {
    try {
      await this.invoke('godot_view_available');
      this.publish({ state: 'idle' });
    } catch (error) {
      this.publish({ state: 'unavailable', reason: String(error) });
    }
  }

  /** Starts `scene` with the files it reads, by their media URLs (the app gives Godot their paths). */
  async start(scene: string, files: Readonly<Record<string, string>>): Promise<void> {
    this.watch(undefined);
    try {
      await this.invoke('godot_view_start', { scene, files });
    } catch (error) {
      this.publish({ state: 'failed', scene, reason: String(error) });
      return;
    }
    this.publish({ state: 'starting', scene });
    this.watch(scene);
  }

  /** The rider's distance over the display's time, and where Godot's picture lies in the window. */
  async timetable(table: GodotViewTimetable): Promise<void> {
    if (this.scene !== undefined) {
      await this.invoke('godot_view_timetable', { segments: table.segments, to: table.to, frame: table.frame });
    }
  }

  async stop(): Promise<void> {
    this.watch(undefined);
    await this.invoke('godot_view_stop');
    this.publish({ state: 'idle' });
  }

  dispose(): void {
    this.watch(undefined);
  }

  /** Asks the app every `STATUS_INTERVAL_MS` while `scene` runs; nothing without one. */
  private watch(scene: string | undefined): void {
    this.cancel?.();
    this.cancel = undefined;
    this.scene = scene;
    if (scene === undefined) return;
    let last: Status['state'] = 'starting';
    this.cancel = this.every(STATUS_INTERVAL_MS, () => {
      this.invoke<Status>('godot_view_status').then(
        (status) => {
          if (this.scene !== scene || status.state === last) return;
          last = status.state;
          if (status.state === 'shown') {
            this.publish({ state: 'shown', scene });
          } else if (status.state === 'failed' || status.state === 'idle') {
            this.publish({ state: 'failed', scene, reason: status.reason ?? 'Godot stopped' });
            this.watch(undefined);
          }
        },
        () => undefined,
      );
    });
  }
}
