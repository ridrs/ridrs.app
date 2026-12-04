// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Training zones by their upper bounds, lowest first, the last one open (ADR 0082): the shape of
 * both `powerZones` (% FTP) and `heartRateZones` (bpm) of the athlete profile.
 */
export type TrainingZones = readonly { readonly name?: string; readonly upTo?: number }[];

export { defaultHeartRateZones, defaultPowerZones } from './zone-models.ts';

/**
 * The 1-based zone a value lies in: the first whose upper bound it does not pass (bounds are
 * inclusive: 55 % is Z1 of Coggan's zones, 55.5 % is Z2), else the last, open zone.
 */
export function zoneOf(value: number, zones: TrainingZones): number {
  const index = zones.findIndex((zone) => zone.upTo !== undefined && value <= zone.upTo);
  return index === -1 ? zones.length : index + 1;
}

/**
 * The bounds of the 1-based zone `zone`: from the bound of the zone below (0 for the first) up to
 * its own; `high` is undefined for the last, open zone. Undefined for a zone the list lacks.
 */
export function zoneBounds(
  zone: number,
  zones: TrainingZones,
): { readonly low: number; readonly high: number | undefined } | undefined {
  if (!Number.isInteger(zone) || zone < 1 || zone > zones.length) return undefined;
  return { low: zones[zone - 2]?.upTo ?? 0, high: zones[zone - 1]?.upTo };
}
