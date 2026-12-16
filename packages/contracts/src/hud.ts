// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineService } from './services.ts';

export const HUD_METRICS = [
  'time',
  'distance',
  'speed',
  'power',
  'heartRate',
  'cadence',
  'gradient',
  'elevation',
  'percentFtp',
] as const;
const metric = z.enum(HUD_METRICS);
export type HudMetric = z.infer<typeof metric>;

// A blank endpoint follows the athlete's scale. Keep room for distinct ticks at both ends.
export const HUD_LIMITS = { power: 3000, heartRate: 250, cadence: 300 } as const;
export const HUD_MIN_SPAN = 10;
function hudRangeSchema(limit: number) {
  return z
    .strictObject({
      min: z
        .int()
        .min(0)
        .max(limit - HUD_MIN_SPAN)
        .nullable(),
      max: z.int().min(HUD_MIN_SPAN).max(limit).nullable(),
    })
    .refine(({ min, max }) => min === null || max === null || max - min >= HUD_MIN_SPAN);
}

export const hudSettingsSchema = z.strictObject({
  // The layout has three to five positions. Only occupied positions must be distinct.
  fields: z
    .array(metric.nullable())
    .min(3)
    .max(5)
    .refine((fields) =>
      fields.every((field, index) => field === null || fields.indexOf(field) === index),
    ),
  routeDistance: z.enum([
    'remaining-total',
    'ridden-total',
    'remaining',
    'ridden',
    'total',
    'hidden',
  ]),
  lthrMarker: z.boolean(),
  power: hudRangeSchema(HUD_LIMITS.power),
  heartRate: hudRangeSchema(HUD_LIMITS.heartRate),
  cadence: hudRangeSchema(HUD_LIMITS.cadence),
  ftpMarker: z.boolean(),
  ftpDuringIntervals: z.boolean(),
  powerAverageMarker: z.boolean(),
  heartRateAverageMarker: z.boolean(),
  progressRing: z.boolean(),
  countdown: z.boolean(),
  repeatDepth: z.union([z.literal(0), z.literal(1), z.literal(2)]),
});

export type HudSettings = z.infer<typeof hudSettingsSchema>;
export type HudRange = HudSettings['power'];
export const DEFAULT_HUD: HudSettings = {
  fields: ['time', 'distance', 'speed'],
  power: { min: null, max: null },
  heartRate: { min: null, max: null },
  cadence: { min: null, max: null },
  routeDistance: 'remaining-total',
  lthrMarker: false,
  ftpMarker: true,
  ftpDuringIntervals: false,
  powerAverageMarker: true,
  heartRateAverageMarker: true,
  progressRing: true,
  countdown: true,
  repeatDepth: 1,
};

export const HUD_KEY = 'hud';
export const hudSettingsState = defineState('hud.settings', hudSettingsSchema);
export const hudSettingsSetService = defineService('hud.set-settings', {
  request: hudSettingsSchema.partial(),
  response: z.strictObject({}),
});
