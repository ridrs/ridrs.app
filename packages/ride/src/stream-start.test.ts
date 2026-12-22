// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RouteOffer } from '@ridrs/contracts';
import { expect, it } from 'vitest';
import { streamStart, streamStartState } from './index.ts';

it('waits through the old failure on retry and stops on a new failure', () => {
  const route = {
    id: 'a',
    availability: { state: 'failed', reason: 'offline', size: 10 },
  } as const;
  const started = streamStart(route);
  expect(streamStartState('a', started, [route])).toBe('waiting');
  expect(
    streamStartState('a', started, [{ ...route, availability: { ...route.availability } }]),
  ).toBe('failed');
  expect(streamStartState('a', started, [])).toBe('failed');
});
it('allows a missing optional video once the route itself is ready', () => {
  const failed: RouteOffer['availability'] = { state: 'failed', reason: 'offline', size: 10 };
  const started = new Map([['video', failed]]);
  expect(streamStartState('a', started, [])).toBe('ready');
  expect(streamStartState('a', started, [{ id: 'video', availability: failed }])).toBe('waiting');
});
