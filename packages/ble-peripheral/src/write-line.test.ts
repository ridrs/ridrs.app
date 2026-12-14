// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WRITE_STALLED, WriteLine } from './write-line.ts';

/** A connection whose writes settle when the test says so. */
function connection() {
  const sent: string[] = [];
  const pending: { resolve: () => void; reject: (e: Error) => void }[] = [];
  const failures: string[] = [];
  const write = (name: string, latest?: string) => ({
    ...(latest === undefined ? {} : { latest }),
    send: () =>
      new Promise<void>((resolve, reject) => {
        sent.push(name);
        pending.push({ resolve, reject });
      }),
    failed: (reason: string) => failures.push(`${name}: ${reason}`),
  });
  const settle = async () => {
    pending.shift()?.resolve();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { sent, pending, failures, write, settle };
}

describe('WriteLine (ADR 0184)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes one after another, the newest of a kind at the end of the line', async () => {
    const c = connection();
    const line = new WriteLine({ stallMs: 5000, stalled: () => undefined });
    line.add(c.write('load 160', 'load'));
    line.add(c.write('load 170', 'load'));
    line.add(c.write('start'));
    line.add(c.write('load 200', 'load'));
    expect(c.sent).toEqual(['load 160']);
    await c.settle();
    await c.settle();
    await c.settle();
    expect(c.sent).toEqual(['load 160', 'start', 'load 200']);
  });

  it('reports a failed write and goes on', async () => {
    const c = connection();
    const line = new WriteLine({ stallMs: 5000, stalled: () => undefined });
    line.add(c.write('a'));
    line.add(c.write('b'));
    c.pending.shift()?.reject(new Error('GATT error'));
    await Promise.resolve();
    await Promise.resolve();
    expect(c.failures).toEqual(['a: GATT error']);
    expect(c.sent).toEqual(['a', 'b']);
  });

  it('a write that hangs stalls the line once and fails once', async () => {
    const c = connection();
    const stalled = vi.fn();
    const line = new WriteLine({ stallMs: 5000, stalled });
    line.add(c.write('a'));
    line.add(c.write('b'));
    vi.advanceTimersByTime(4999);
    expect(stalled).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stalled).toHaveBeenCalledOnce();
    expect(c.failures).toEqual([`a: ${WRITE_STALLED}`]);
    line.close();
    c.pending.shift()?.reject(new Error('disconnected'));
    await Promise.resolve();
    await Promise.resolve();
    expect(c.failures).toEqual([`a: ${WRITE_STALLED}`]);
    expect(c.sent).toEqual(['a']);
  });

  it('takes no writes once closed', () => {
    const c = connection();
    const line = new WriteLine({ stallMs: 5000, stalled: () => undefined });
    line.close();
    line.add(c.write('a'));
    expect(c.sent).toEqual([]);
  });
});
