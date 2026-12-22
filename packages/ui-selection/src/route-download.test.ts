// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, expect, it, vi } from 'vitest';
import { RouteDownload } from './route-download.ts';

const low = { id: '720p', label: '720p' };
const high = { id: '1080p', label: '1080p' };
afterEach(() => {
  vi.useRealTimers();
});

it.each([
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
])('only the last A may start after A, B, A resolve in order %i, %i, %i', async (...order) => {
  const replies: (() => void)[] = [];
  const fetch = vi.fn(async () => {});
  const flow = new RouteDownload(
    () => new Promise((resolve) => replies.push(() => resolve([low]))),
    fetch,
  );
  const reads = [flow.start('A'), flow.start('B'), flow.start('A')];
  for (const i of order) {
    replies[i]?.();
    await reads[i];
    expect(fetch).toHaveBeenCalledTimes(order.indexOf(i) >= order.indexOf(2) ? 1 : 0);
  }
  expect(fetch).toHaveBeenCalledWith('A', '720p');
});

it('cancels the delayed dialog and ignores a late failure', async () => {
  vi.useFakeTimers();
  let fail = () => {};
  const open = vi.fn();
  const flow = new RouteDownload(
    () =>
      new Promise((_, reject) => {
        fail = () => reject(new Error('old'));
      }),
    vi.fn(),
  );
  const read = flow.start('A', 150, open);
  flow.cancel();
  vi.advanceTimersByTime(200);
  fail();
  await read;
  expect(open).not.toHaveBeenCalled();
  expect(flow.snapshot()).toBeUndefined();
});

it('consumes only the current choice, once, even before the service answers', async () => {
  const fetch = vi.fn(async () => {});
  const flow = new RouteDownload(async () => [low, high], fetch);
  await flow.start('A');
  const old = flow.snapshot();
  await flow.start('A');
  const choice = flow.snapshot();
  if (!old || !choice) throw new Error('missing choices');
  await flow.choose(old, low.id);
  const started = flow.choose(choice, high.id);
  await flow.choose(choice, high.id);
  flow.cancel();
  await started;
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith('A', high.id);
});
