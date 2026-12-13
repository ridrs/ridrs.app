// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The readable units of a template file (ADR 0174): durations "45s", "12m", "1h30m" (or seconds),
 * power "90%", "100w" or a ramp "50%..75%", ranges "8m..20m" or "2..5".
 */

import type { TemplateUnit } from './model.ts';

/** "1h30m", "12m", "45s", "3m15s" or a number of seconds → seconds, or NaN. */
export function parseTime(value: unknown): number {
  if (typeof value === 'number') return value > 0 ? value : Number.NaN;
  const m = /^\s*(?:(\d+(?:\.\d+)?)h)?\s*(?:(\d+(?:\.\d+)?)m)?\s*(?:(\d+(?:\.\d+)?)s)?\s*$/.exec(
    String(value ?? ''),
  );
  if (!m || (!m[1] && !m[2] && !m[3])) return Number.NaN;
  const s = Math.round(Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0));
  return s > 0 ? s : Number.NaN;
}

/** Seconds → the shortest readable time: 600 → "10m", 195 → "3m15s", 5400 → "1h30m". */
export function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const r = seconds % 60;
  return `${h ? `${h}h` : ''}${m ? `${m}m` : ''}${r ? `${r}s` : ''}` || '0s';
}

/** "90%" or "90" → 90 (percent); NaN otherwise. */
export function parsePercent(value: unknown): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*%?\s*$/.exec(String(value));
  return m ? Number(m[1]) : Number.NaN;
}

/** "120w" → 120 (watts); NaN otherwise. */
function parseWatts(value: string): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[wW]\s*$/.exec(value);
  return m ? Number(m[1]) : Number.NaN;
}

/** A power and its unit: "90%" → [90]; "50%..75%" → [50, 75] (a ramp); "100w" in watts. */
export interface Power {
  readonly values: readonly number[];
  readonly unit: TemplateUnit;
}

/** "90%", "100w" or a ramp "50%..75%" → its values and unit, or null. */
export function parsePowerWithUnit(value: unknown): Power | null {
  const parts = typeof value === 'number' ? [String(value)] : String(value ?? '').split('..');
  if (parts.length > 2) return null;
  const watts = parts.map(parseWatts);
  if (watts.every((x) => x > 0 && x <= 3000)) return { values: watts, unit: 'watts' };
  const percent = parts.map(parsePercent);
  if (percent.every((x) => x > 0 && x < 400)) return { values: percent, unit: 'percent-ftp' };
  return null;
}

/** "90%" → [90]; "50%..75%" → [50, 75]; the website's version 1 had percent only. */
export function parsePower(value: unknown): number[] | null {
  const power = parsePowerWithUnit(value);
  return power && power.unit === 'percent-ftp' ? [...power.values] : null;
}

/** "a..b" or [a, b] with a parser per end → [a, b] with a ≤ b, else null. */
export function parseRange(
  value: unknown,
  parse: (each: unknown) => number,
): [number, number] | null {
  const parts = Array.isArray(value) ? value : String(value ?? '').split('..');
  if (parts.length !== 2) return null;
  const a = parse(parts[0]);
  const b = parse(parts[1]);
  return Number.isFinite(a) && Number.isFinite(b) && a <= b ? [a, b] : null;
}

/** A whole number above 0, or NaN. */
export const parseCount = (value: unknown): number =>
  Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : Number.NaN;
