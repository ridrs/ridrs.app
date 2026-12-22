// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type RouteDownloadOption,
  routeDownloadOptionsService,
  routeFetchService,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';

export type DownloadChoice = { readonly key: string } & (
  | { readonly phase: 'reading' }
  | { readonly phase: 'failed'; readonly reason: string }
  | { readonly phase: 'choosing'; readonly options: readonly RouteDownloadOption[] }
);

/** One view's unconfirmed download. Neither a route key nor a quality identifies a lookup. */
export class RouteDownload {
  private readonly listeners = new Set<() => void>();
  private current?: DownloadChoice;
  private visible?: DownloadChoice;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly options: (key: string) => Promise<readonly RouteDownloadOption[]>,
    private readonly fetch: (key: string, option?: string) => Promise<unknown>,
  ) {}

  readonly snapshot = () => this.visible;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private show(choice?: DownloadChoice) {
    if (this.visible === choice) return;
    this.visible = choice;
    for (const listener of this.listeners) listener();
  }

  readonly cancel = () => {
    clearTimeout(this.timer);
    this.current = undefined;
    this.show();
  };

  async start(key: string, delay = 0, onOpen?: () => void): Promise<void> {
    this.cancel();
    const reading: DownloadChoice = { key, phase: 'reading' };
    this.current = reading;
    const present = (choice: DownloadChoice) => {
      if (this.current !== reading) return;
      clearTimeout(this.timer);
      const opening = !this.visible;
      this.current = choice;
      this.show(choice);
      if (opening && this.current === choice) onOpen?.();
    };
    if (delay) this.timer = setTimeout(() => present(reading), delay);
    else present(reading);
    let options: readonly RouteDownloadOption[];
    try {
      options = await this.options(key);
    } catch (error) {
      present({
        key,
        phase: 'failed',
        reason: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    if (this.current !== reading) return;
    if (options.length > 1) {
      present({ key, phase: 'choosing', options });
      return;
    }
    this.cancel();
    await this.fetch(key, options[0]?.id);
  }

  async choose(choice: DownloadChoice, option: string): Promise<void> {
    if (choice !== this.current || choice.phase !== 'choosing') return;
    if (!choice.options.some((item) => item.id === option)) return;
    // Consume the choice before crossing the service boundary. Leaving cannot undo a start.
    this.current = undefined;
    try {
      await this.fetch(choice.key, option);
      if (this.visible === choice) this.show();
    } catch (error) {
      if (this.visible !== choice) return;
      this.current = choice;
      throw error;
    }
  }
}

export function routeDownload(ctx: Pick<UiContext, 'call'>): RouteDownload {
  return new RouteDownload(
    async (key) => (await ctx.call(routeDownloadOptionsService, { key })).options,
    (key, option) => ctx.call(routeFetchService, { key, ...(option ? { option } : {}) }),
  );
}
