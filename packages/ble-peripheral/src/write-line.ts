// SPDX-License-Identifier: AGPL-3.0-or-later

/** A write waiting for its turn on a connection. */
export interface LineWrite {
  /**
   * Its kind, when only the newest write of the kind matters (a trainer's gear or load): a
   * waiting write of the same kind is dropped for this one.
   */
  readonly latest?: string;
  /** Hands the write to the connection; settles when the connection is done with it. */
  readonly send: () => Promise<void>;
  /** The write failed or stalled; called at most once. */
  readonly failed: (reason: string) => void;
}

export interface WriteLineOptions {
  /** How long a write may take before the connection counts as stalled. */
  readonly stallMs: number;
  /** A write did not settle in time; the line takes no more writes until it is closed. */
  readonly stalled: () => void;
}

/** What a stalled write reports as its failure. */
export const WRITE_STALLED = 'write stalled';

/**
 * The writes of one connection, one after another (ADR 0184): the newest of each kind waits
 * behind the write in flight, at the end of the line, and a write that does not settle in time
 * stalls the line.
 */
export class WriteLine {
  private readonly waiting: LineWrite[] = [];
  private busy = false;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: WriteLineOptions) {}

  add(write: LineWrite): void {
    if (this.closed) {
      return;
    }
    if (write.latest !== undefined) {
      const older = this.waiting.findIndex((w) => w.latest === write.latest);
      if (older >= 0) {
        this.waiting.splice(older, 1);
      }
    }
    this.waiting.push(write);
    this.next();
  }

  /** Drops the waiting writes and takes no more; the write in flight is left to its connection. */
  close(): void {
    this.closed = true;
    this.waiting.length = 0;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private next(): void {
    if (this.busy || this.closed) {
      return;
    }
    const write = this.waiting.shift();
    if (!write) {
      return;
    }
    this.busy = true;
    let settled = false;
    const settle = (reason: string | undefined): boolean => {
      if (settled || this.closed) {
        return false;
      }
      settled = true;
      clearTimeout(this.timer);
      this.timer = undefined;
      if (reason !== undefined) {
        write.failed(reason);
      }
      return true;
    };
    this.timer = setTimeout(() => {
      if (settle(WRITE_STALLED)) {
        this.options.stalled();
      }
    }, this.options.stallMs);
    write.send().then(
      () => this.done(settle(undefined)),
      (error: unknown) => this.done(settle(error instanceof Error ? error.message : String(error))),
    );
  }

  /** A write settled: the next one goes, unless it had stalled the line before. */
  private done(inTime: boolean): void {
    if (!inTime) {
      return;
    }
    this.busy = false;
    this.next();
  }
}
