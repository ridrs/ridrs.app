// SPDX-License-Identifier: AGPL-3.0-or-later

import { DARK_ZONES, LIGHT_ZONES, paletteSlot } from '@ridrs/presentation';
import { defaultPowerZones, zoneOf } from '@ridrs/workout';

/** A fixed intensity scale for comparing prescriptions. Personal zone filters stay independent. */
const levels = defaultPowerZones();
const intensity = ['easy', 'endurance', 'tempo', 'threshold', 'hard', 'sprint', 'max'];

export function intensityColour(percent: number | undefined): string {
  if (percent === undefined) return 'var(--wc-neutral)';
  return `var(--wc-${intensity[zoneOf(percent, levels) - 1]})`;
}

/** The CSS custom properties of both themes: `--wc-z1` … `--wc-z10`. */
export const PALETTE_CSS = `
.wc[data-variant="micro"] {
  --wc-easy: rgb(49 143 255); --wc-endurance: rgb(0 214 231);
  --wc-tempo: rgb(60 220 132); --wc-threshold: rgb(157 236 61);
  --wc-hard: rgb(255 122 24); --wc-sprint: rgb(255 84 54); --wc-max: rgb(255 55 112);
}
:root { ${DARK_ZONES.map((c, i) => `--wc-z${i + 1}: ${c};`).join(' ')}
  --wc-neutral: #5d7088; --wc-line: #8b9db2; --wc-text: #f2f5fa; --wc-muted: #93a1b8;
  --wc-surface: #131c2e; --wc-focus: #ccff00; }
@media (prefers-color-scheme: light) { :root:not([data-theme="dark"]) {
  ${LIGHT_ZONES.map((c, i) => `--wc-z${i + 1}: ${c};`).join(' ')}
  --wc-neutral: #8a9bb0; --wc-line: #5c6b80; --wc-text: #101828; --wc-muted: #52607a;
  --wc-surface: #ffffff; --wc-focus: #0a58ff; } }
:root[data-theme="light"] { ${LIGHT_ZONES.map((c, i) => `--wc-z${i + 1}: ${c};`).join(' ')}
  --wc-neutral: #8a9bb0; --wc-line: #5c6b80; --wc-text: #101828; --wc-muted: #52607a;
  --wc-surface: #ffffff; --wc-focus: #0a58ff; }
`;

/** The fill of a zone, as a CSS colour; neutral without a zone. */
export function zoneColour(zone: number | undefined, count: number): string {
  return zone === undefined ? 'var(--wc-neutral)' : `var(--wc-z${paletteSlot(zone, count) + 1})`;
}
