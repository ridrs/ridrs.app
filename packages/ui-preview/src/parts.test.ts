// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment happy-dom

import { act, type ComponentProps, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DetailPage } from './parts.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DetailPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens at its top and unmounts where scrollIntoView returns a promise, as in Chromium', async () => {
    const scrolled = vi.fn(() => Promise.resolve());
    Element.prototype.scrollIntoView = scrolled as unknown as Element['scrollIntoView'];
    const failures: unknown[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => failures.push(args[0]));
    const onError = (event: ErrorEvent) => failures.push(event.error ?? event.message);
    window.addEventListener('error', onError);
    const props: ComponentProps<typeof DetailPage> = {
      label: 'Route',
      hero: null,
      onBack: () => {},
      children: null,
    };
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(createElement(DetailPage, props)));
      expect(scrolled).toHaveBeenCalledWith({ block: 'start' });
      await act(async () => root.unmount());
    } catch (error) {
      failures.push(error);
    } finally {
      window.removeEventListener('error', onError);
      container.remove();
    }
    expect(failures.map(String)).toEqual([]);
  });
});
