// SPDX-License-Identifier: AGPL-3.0-or-later

import { type HeartRateZones, type PowerZones, powerZonesSchema } from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import type { CSSProperties } from 'react';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';

type Zones = PowerZones | HeartRateZones;
export type ZoneKind = 'power' | 'heartRate';

/** Ten zones at most, as the contract says (ADR 0082). */
const MAX_ZONES = 10;

/**
 * The ten-slot cool-to-hot zone ramp (structured-workouts.md, section 6): neighbouring slots differ
 * in both hue and lightness so zones stay distinguishable across colour-vision deficiencies.
 */
export const ZONE_COLORS = [
  '#2d6bff',
  '#59a6cf',
  '#0ffae3',
  '#7ee081',
  '#d8f53d',
  '#ebb34b',
  '#f68c14',
  '#fe3b6b',
  '#ff70e0',
  '#9b5cfa',
] as const;

/** Maps a 1-based zone index across the ten-colour ramp for `count` configured zones. */
export function zoneColorOf(zone: number, count: number): string {
  const slots = ZONE_COLORS.length;
  const total = Math.min(Math.max(Math.round(count), 1), slots);
  const index = Math.min(Math.max(Math.round(zone), 1), Math.max(count, 1)) - 1;
  const slot =
    count > slots
      ? Math.min(index, slots - 1)
      : total === 1
        ? 0
        : Math.round((index * (slots - 1)) / (total - 1));
  return ZONE_COLORS[slot] ?? ZONE_COLORS[0];
}

/** Formats the right-hand limit or range shown for one zone on the compact overview table. */
export function formatZoneOverviewLimit(
  kind: ZoneKind,
  zones: Zones,
  index: number,
  ftp: number | undefined,
  text: Pick<Messages, 'zoneAbove' | 'zoneUpTo'>,
): string {
  const zone = zones[index];
  if (!zone) return '';
  const last = index === zones.length - 1;
  const below = zones[index - 1]?.upTo ?? 0;

  if (kind === 'power') {
    if (ftp !== undefined) {
      const watts = (pct: number) => `${Math.round(ftp * (pct / 100))} W`;
      if (last) return text.zoneAbove(watts(below));
      return zone.upTo === undefined ? '' : text.zoneUpTo(watts(zone.upTo));
    }
    if (last) return text.zoneAbove(`${below} % FTP`);
    return zone.upTo === undefined ? '' : text.zoneUpTo(`${zone.upTo} % FTP`);
  }

  if (last) return text.zoneAbove(`${below} bpm`);
  if (zone.upTo === undefined) return '';
  if (index === 0) return text.zoneUpTo(`${zone.upTo} bpm`);
  return `${below + 1}–${zone.upTo} bpm`;
}

export const ZONES_CSS = `
.me-zone-list { display: flex; flex-direction: column; }
.me-zone-row { display: grid; grid-template-columns: 22px 12px minmax(0, 1fr) auto;
  align-items: center; gap: 10px; min-height: 38px; padding: 4px 6px;
  border-bottom: 1px solid rgb(255 255 255 / .06); border-radius: 4px;
  transition: background var(--ridrs-ease); }
.me-zone-row:last-child { border-bottom: 0; }
:root[data-input-mode="pointer"]:not([data-cursor-hidden]) .me-zone-row:hover {
  background: rgb(255 255 255 / .035); }
.me-zone-index { font: 500 12px var(--ridrs-font-mono); color: var(--ridrs-text-muted);
  text-align: center; font-variant-numeric: tabular-nums; }
.me-zone-swatch { width: 10px; height: 10px; border-radius: 50%;
  background: var(--zone-color, var(--ridrs-info));
  box-shadow: 0 0 8px color-mix(in srgb, var(--zone-color, #00f0ff) 60%, transparent); }
.me-zone-text { min-width: 0; overflow-wrap: anywhere;
  color: var(--ridrs-text); font-size: 14px; font-weight: 500; line-height: 1.25; }
.me-zone-range { font: 500 13px var(--ridrs-font-mono); color: var(--ridrs-text-muted);
  font-variant-numeric: tabular-nums; white-space: nowrap; text-align: right; }

.me-zones { display: flex; flex-direction: column; gap: 8px; }
.me-zone { display: grid;
  grid-template-columns: 20px 10px minmax(96px, 1fr) 82px minmax(76px, auto) 36px;
  align-items: center; gap: 8px; }
.me-zones[data-kind="heartRate"] .me-zone {
  grid-template-columns: 20px 10px minmax(110px, 1fr) 92px 36px; }
.me-zone-number { font: 500 12px var(--ridrs-font-mono); text-align: center;
  color: var(--ridrs-text-muted); font-variant-numeric: tabular-nums; }
.me-zone-field { min-height: 36px; min-width: 0; padding: 5px 9px; border: 0;
  box-shadow: var(--ridrs-edge); border-radius: var(--ridrs-radius-sm);
  background: rgb(7 11 20 / .65); color: var(--ridrs-text);
  font: 14px var(--ridrs-font-text); font-variant-numeric: tabular-nums; }
.me-zone-field[aria-invalid="true"] { box-shadow: inset 0 0 0 1px var(--ridrs-warn); }
.me-zone-open { color: var(--ridrs-text-muted); font: 500 12px var(--ridrs-font-mono);
  padding: 0 4px; white-space: nowrap; }
.me-zone-absolute { font: 500 12px var(--ridrs-font-mono); font-variant-numeric: tabular-nums;
  color: var(--ridrs-text-muted); white-space: nowrap; text-align: right; }
.me-zone-problem { margin: 2px 0 0; color: var(--ridrs-warn); font-size: 13px; }
.me-zone-remove { display: inline-grid; place-items: center; width: 36px; height: 36px; padding: 0;
  border: 0; border-radius: var(--ridrs-radius-sm); box-shadow: var(--ridrs-edge);
  background: rgb(255 255 255 / .04); color: var(--ridrs-text-muted); font-size: 16px; cursor: pointer; }
.me-zone-remove:disabled { opacity: .35; cursor: default; }
.me-zone-actions { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 6px; }
@container me-page (max-width: 560px) {
  .me-zone { grid-template-columns: 18px 10px minmax(0, 1fr) 76px 36px; }
  .me-zone-absolute { display: none; }
}
[data-breakpoint="compact"] .me-zone { grid-template-columns: 18px 10px minmax(0, 1fr) 76px 36px; }
[data-breakpoint="compact"] .me-zone-absolute { display: none; }
`;

/** The problem of a list of zones as the contract finds it, or undefined for a valid one. */
export function zonesProblem(zones: Zones): string | undefined {
  const result = powerZonesSchema.safeParse(zones);
  return result.success ? undefined : (result.error.issues[0]?.message ?? '');
}

/** One zone more: the open last zone gets a bound, a new open one follows. */
export function withAddedZone(zones: Zones, step: number, first: number): Zones {
  if (zones.length >= MAX_ZONES) return zones;
  const last = zones.at(-1);
  const before = zones.at(-2)?.upTo;
  const bound = before === undefined ? first : before + step;
  return [...zones.slice(0, -1), { ...last, upTo: Math.round(bound) }, {}];
}

/** One zone less; the zone below a removed last one becomes the open one. */
export function withoutZone(zones: Zones, index: number): Zones {
  if (zones.length <= 1) return zones;
  const rest = zones.filter((_, i) => i !== index);
  if (index !== zones.length - 1) return rest;
  const { upTo: _upTo, ...open } = rest[rest.length - 1] ?? {};
  return [...rest.slice(0, -1), open];
}

/** Compact read-only overview table of power or heart rate zones (ADR 0132). */
export function ZonesOverview({
  ctx,
  kind,
  zones,
  ftp,
}: {
  readonly ctx: UiContext;
  readonly kind: ZoneKind;
  readonly zones: Zones;
  readonly ftp?: number | undefined;
}) {
  const text = useMessages(ctx, messages);
  return (
    <div className="me-zone-list" data-testid={`${kind}-zones-overview`}>
      {zones.map((zone, index) => {
        const n = index + 1;
        const swatchStyle = { '--zone-color': zoneColorOf(n, zones.length) } as CSSProperties;
        return (
          // Position is the zone's identity.
          // biome-ignore lint/suspicious/noArrayIndexKey: positional zone rows
          <div className="me-zone-row" key={index} data-testid={`${kind}-overview-zone-${n}`}>
            <span className="me-zone-index" data-zone-num>
              {n}
            </span>
            <span className="me-zone-swatch" data-zone-swatch style={swatchStyle} aria-hidden="true" />
            <span className="me-zone-text" data-zone-name>
              {zone.name || text.zoneDefaultName(n)}
            </span>
            <span className="me-zone-range" data-zone-limit>
              {formatZoneOverviewLimit(kind, zones, index, ftp, text)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The editor of one list of zones (ADR 0082): name and upper bound per zone, in % FTP for power
 * (with watts beside it when there is an FTP) and in bpm for heart rate; add, remove, reset. It
 * only changes a draft; the Me page's Save sends it.
 */
export function ZonesEditor({
  ctx,
  kind,
  zones,
  ftp,
  readOnly,
  defaults,
  onChange,
}: {
  readonly ctx: UiContext;
  readonly kind: ZoneKind;
  readonly zones: Zones;
  readonly ftp?: number | undefined;
  readonly readOnly: boolean;
  /** The defaults to reset to; none where there are none to offer (heart rate without an LTHR). */
  readonly defaults?: Zones | undefined;
  readonly onChange: (zones: Zones) => void;
}) {
  const text = useMessages(ctx, messages);
  const power = kind === 'power';
  const label = power ? text.powerZoneLabel : text.heartRateZoneLabel;
  const unit = power ? '% FTP' : 'bpm';
  const problem = zonesProblem(zones);
  const edit = (index: number, change: { name?: string; upTo?: number | undefined }) =>
    onChange(
      zones.map((zone, i) => {
        if (i !== index) return zone;
        const name = 'name' in change ? change.name : zone.name;
        const upTo = 'upTo' in change ? change.upTo : zone.upTo;
        return { ...(name ? { name } : {}), ...(upTo !== undefined && !Number.isNaN(upTo) ? { upTo } : {}) };
      }),
    );
  const watts = (percent: number) => `${Math.round((ftp ?? 0) * (percent / 100))} W`;
  return (
    <div className="me-zones" data-kind={kind} data-testid={`${kind}-zones`}>
      {zones.map((zone, index) => {
        const last = index === zones.length - 1;
        const n = index + 1;
        const below = zones[index - 1]?.upTo ?? 0;
        const invalid = problem !== undefined && !last && (zone.upTo === undefined || zone.upTo <= below);
        const swatchStyle = { '--zone-color': zoneColorOf(n, zones.length) } as CSSProperties;
        return (
          // The list is edited in place and has no ids: the position is the identity.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          <div className="me-zone" key={index} data-testid={`${kind}-zone-${n}`}>
            <span className="me-zone-number">{n}</span>
            <span className="me-zone-swatch" style={swatchStyle} aria-hidden="true" />
            <input
              className="me-zone-field"
              aria-label={text.zoneName(label, n)}
              placeholder={text.zoneDefaultName(n)}
              maxLength={40}
              value={zone.name ?? ''}
              disabled={readOnly}
              onChange={(event) => edit(index, { name: event.target.value })}
            />
            {last ? (
              <span className="me-zone-open" data-testid={`${kind}-zone-${n}-bound`}>
                {text.zoneAbove(`${below} ${unit}`)}
              </span>
            ) : (
              <input
                className="me-zone-field"
                type="number"
                inputMode="numeric"
                min={1}
                aria-label={text.zoneBound(label, n, unit)}
                aria-invalid={invalid}
                value={zone.upTo ?? ''}
                disabled={readOnly}
                onChange={(event) =>
                  edit(index, { upTo: event.target.value === '' ? undefined : Number(event.target.value) })
                }
              />
            )}
            {power ? (
              ftp !== undefined ? (
                <span className="me-zone-absolute" data-testid={`${kind}-zone-${n}-watts`}>
                  {last
                    ? text.zoneAbove(watts(below))
                    : zone.upTo === undefined
                      ? ''
                      : text.zoneUpTo(watts(zone.upTo))}
                </span>
              ) : (
                <span className="me-zone-absolute" />
              )
            ) : null}
            <button
              type="button"
              className="me-zone-remove"
              aria-label={text.removeZone(label, n)}
              disabled={readOnly || zones.length <= 1}
              onClick={() => onChange(withoutZone(zones, index))}
            >
              ×
            </button>
          </div>
        );
      })}
      {problem !== undefined ? (
        <p className="me-zone-problem" role="status">
          {text.zonesInvalid(label, text.zoneReasons[problem] ?? text.zoneReasonFallback)}
        </p>
      ) : null}
      <div className="me-zone-actions">
        <button
          type="button"
          className="pv-button me-sub-btn"
          disabled={readOnly || zones.length >= MAX_ZONES}
          onClick={() => onChange(withAddedZone(zones, power ? 10 : 5, power ? 100 : 150))}
        >
          {text.addZone(label)}
        </button>
        {defaults ? (
          <button
            type="button"
            className="pv-button me-sub-btn"
            disabled={readOnly}
            onClick={() => onChange(defaults)}
          >
            {text.resetZones(power ? text.powerZones : text.heartRateZones)}
          </button>
        ) : null}
      </div>
    </div>
  );
}
