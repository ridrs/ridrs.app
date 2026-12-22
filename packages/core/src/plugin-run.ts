// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Clock, type EventSubscription, RidrsError, type TaskId } from '@ridrs/contracts';

/** One start, including initialize on the first start. Never reopened or shared with its successor. */
export class PluginRun {
  private readonly controller = new AbortController();
  readonly signal = this.controller.signal;
  private readonly tasks = new Set<TaskId>();
  private readonly observations = new Set<EventSubscription>();
  private released = false;
  private stopping?: Promise<void>;
  readonly clock: Clock;

  constructor(
    private readonly pluginId: string,
    private readonly hostClock: Clock,
  ) {
    this.clock = Object.freeze({
      now: () => hostClock.now(),
      scheduleAt: (timestamp: number, callback: () => void): TaskId => {
        this.assertOpen();
        const id = hostClock.scheduleAt(timestamp, () => {
          if (this.tasks.delete(id) && !this.signal.aborted) callback();
        });
        this.tasks.add(id);
        return id;
      },
      scheduleEvery: (interval: number, callback: () => void): TaskId => {
        this.assertOpen();
        const id = hostClock.scheduleEvery(interval, () => {
          if (!this.signal.aborted) callback();
        });
        this.tasks.add(id);
        return id;
      },
      cancel: (id: TaskId) => {
        if (this.tasks.delete(id)) hostClock.cancel(id);
      },
    });
  }

  private inactive(): never {
    throw new RidrsError(
      'plugin-not-active',
      `Plugin "${this.pluginId}" no longer owns this start`,
      { pluginId: this.pluginId },
    );
  }

  readonly assertOpen = (): void => {
    if (this.signal.aborted) this.inactive();
  };

  /** A device can still announce its final disconnect inside stop, until its hook returns. */
  readonly assertAttached = (): void => {
    if (this.released) this.inactive();
  };

  observe(subscription: EventSubscription): EventSubscription {
    this.observations.add(subscription);
    return {
      unsubscribe: () => {
        if (this.observations.delete(subscription)) subscription.unsubscribe();
      },
    };
  }

  /** Revoke new work synchronously, even if a service handler is next in the microtask queue. */
  stop(cleanup: () => Promise<void>): Promise<void> {
    if (!this.stopping) {
      this.stopping = Promise.resolve().then(cleanup);
      this.controller.abort();
    }
    return this.stopping;
  }

  release(): void {
    this.released = true;
    this.controller.abort();
    for (const id of this.tasks) this.hostClock.cancel(id);
    this.tasks.clear();
    for (const observation of this.observations) observation.unsubscribe();
    this.observations.clear();
  }
}
