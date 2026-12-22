// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';
import { pickOverview } from './map-projection.ts';

it('maps clicks through the letterbox and ignores a collapsed overview', () => {
  const bounds = { width: 1000, height: 500, left: 40, top: 15 };
  const track = [
    { latitude: 0, longitude: 0, distance: 0 },
    { latitude: 1, longitude: 1, distance: 1200 },
  ];
  const point = { clientX: 540, clientY: 265 };
  const project = (place: { latitude: number }) => ({
    x: 800 * place.latitude,
    y: 500 * place.latitude,
  });
  expect(pickOverview(point, bounds, project, track, [])?.distance).toBeCloseTo(600);
  expect(pickOverview(point, { ...bounds, width: 0 }, project, track, [])).toBeUndefined();
  expect(pickOverview(point, bounds, project, undefined, [])).toBeUndefined();
});
