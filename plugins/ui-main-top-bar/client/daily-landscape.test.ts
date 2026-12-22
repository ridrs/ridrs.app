// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { dailyLandscape } from './daily-landscape.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('daily landscape', () => {
  it('can draw each of the five scenes and restores the crop after a restart', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key),
        setItem: (key: string, value: string) => store.set(key, value),
      },
    });
    const random = vi.spyOn(Math, 'random');
    const pictures = new Set<string>();
    const morning = new Date(2026, 11, 16, 8);
    for (let i = 0; i < 5; i++) {
      vi.resetModules();
      store.clear();
      random.mockReturnValue((i + 0.5) / 5);
      const pick = (await import('./daily-landscape.ts')).dailyLandscape(morning);
      pictures.add(pick.image);
      vi.resetModules();
      random.mockReturnValue(i === 0 ? 0.9 : 0);
      expect(
        (await import('./daily-landscape.ts')).dailyLandscape(new Date(2026, 11, 16, 22)),
      ).toEqual(pick);
    }
    expect(pictures.size).toBe(5);
  });

  it('retains the choice in memory if storage is read-only and excludes it on the next visit', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => 'stale|0',
        setItem: () => {
          throw new Error('read-only');
        },
      },
    });
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    const first = dailyLandscape(new Date(2026, 2, 29, 0, 1));
    random.mockReturnValue(0.99);
    expect(dailyLandscape(new Date(2026, 2, 29, 23, 59))).toEqual(first);
    random.mockReturnValue(0);
    expect(dailyLandscape(new Date(2026, 3, 5))).not.toEqual(first);
  });
});
