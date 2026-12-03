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

/* The zones are always editable (ADR 0141), in fields that read like the profile: no frame until
   the pointer or the focus is on them. */
export const ZONES_CSS = `
.me-zones { display: flex; flex-direction: column; }
.me-zone { display: grid;
  grid-template-columns: 18px 10px minmax(0, 1fr) 104px auto 22px;
  align-items: center; gap: 4px; min-height: 40px; padding: 2px 4px;
  border-bottom: 1px solid rgb(255 255 255 / .06); border-radius: 4px;
  transition: background var(--ridrs-ease); }
.me-zone:last-child { border-bottom: 0; }
.me-zones[data-kind="heartRate"] .me-zone {
  grid-template-columns: 18px 10px minmax(0, 1fr) 96px 22px; }
:root[data-input-mode="pointer"]:not([data-cursor-hidden]) .me-zone:hover,
.me-zone:focus-within { background: rgb(255 255 255 / .035); }
.me-zone-number { font: 500 12px var(--ridrs-font-mono); text-align: center;
  color: var(--ridrs-text-muted); font-variant-numeric: tabular-nums; }
.me-zone-swatch { width: 10px; height: 10px; border-radius: 50%;
  background: var(--zone-color, var(--ridrs-info));
  box-shadow: 0 0 8px color-mix(in srgb, var(--zone-color, #00f0ff) 60%, transparent); }
.me-zone-field { min-height: 32px; min-width: 0; width: 100%; padding: 4px 5px; margin: 0;
  border: 0; border-radius: var(--ridrs-radius-sm); box-shadow: none; background: transparent;
  color: var(--ridrs-text); font: 500 13.5px var(--ridrs-font-text); font-variant-numeric: tabular-nums;
  transition: background var(--ridrs-ease), box-shadow var(--ridrs-ease); }
.me-zone-field::placeholder { color: var(--ridrs-text-muted); }
.me-zone-field:not(:disabled):hover { background: rgb(7 11 20 / .45); box-shadow: var(--ridrs-edge); }
.me-zone-field:focus { outline: none; background: rgb(7 11 20 / .7);
  box-shadow: inset 0 0 0 1px var(--ridrs-accent); }
.me-zone-field:disabled { opacity: 1; color: var(--ridrs-text); -webkit-text-fill-color: var(--ridrs-text); }
.me-zone-field[aria-invalid="true"] { box-shadow: inset 0 0 0 1px var(--ridrs-warn); }
.me-zone-field[type="number"] { appearance: textfield; -moz-appearance: textfield; text-align: right;
  font: 500 13px var(--ridrs-font-mono); padding-right: 4px; }
.me-zone-field[type="number"]::-webkit-inner-spin-button,
.me-zone-field[type="number"]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.me-zone-bound { display: grid; grid-template-columns: minmax(0, 64px) 3ch; justify-content: end;
  align-items: center; gap: 4px; }
.me-zone-unit { font: 500 12px var(--ridrs-font-mono); color: var(--ridrs-text-muted); white-space: nowrap; }
.me-zones[data-kind="heartRate"] .me-zone-bound { grid-template-columns: minmax(0, 56px) 3ch; }
.me-zone-open { color: var(--ridrs-text-muted); font: 500 12px var(--ridrs-font-mono);
  padding: 0; white-space: nowrap; text-align: right; }
.me-zone-absolute { padding-left: 6px; font: 500 13px var(--ridrs-font-mono); font-variant-numeric: tabular-nums;
  color: var(--ridrs-text-muted); white-space: nowrap; text-align: right; }
.me-zone-problem { margin: 6px 0 0; color: var(--ridrs-warn); font-size: 13px; }
.me-zone-remove { display: inline-grid; place-items: center; width: 22px; height: 28px; padding: 0;
  border: 0; border-radius: var(--ridrs-radius-sm); background: transparent;
  color: var(--ridrs-text-muted); font-size: 17px; cursor: pointer; opacity: .45;
  transition: opacity var(--ridrs-ease), background var(--ridrs-ease), color var(--ridrs-ease); }
.me-zone:hover .me-zone-remove, .me-zone-remove:focus-visible { opacity: 1; }
.me-zone-remove:not(:disabled):hover { background: rgb(255 255 255 / .06); color: var(--ridrs-text); }
.me-zone-remove:disabled { opacity: .2; cursor: default; }
.me-zone-remove[data-hidden] { visibility: hidden; }
.me-zone-actions { display: flex; flex-wrap: wrap; gap: 4px 14px; padding-top: 10px;
  border-top: 1px solid rgb(255 255 255 / .06); }
.me-zone-action { min-height: 30px; padding: 4px 2px; border: 0; background: transparent;
  color: var(--ridrs-text-muted); font: 500 13px var(--ridrs-font-text); cursor: pointer;
  transition: color var(--ridrs-ease); }
.me-zone-action:not(:disabled):hover { color: var(--ridrs-info); }
.me-zone-action:focus-visible { outline: 2px solid var(--ridrs-focus, var(--ridrs-accent)); outline-offset: 2px;
  border-radius: 3px; }
.me-zone-action:disabled { opacity: .4; cursor: default; }
@container me-page (max-width: 560px) {
  .me-zone, .me-zones[data-kind="heartRate"] .me-zone { grid-template-columns: 18px 10px minmax(0, 1fr) 104px 22px; }
  .me-zone-absolute { display: none; }
}
[data-breakpoint="compact"] .me-zone { grid-template-columns: 18px 10px minmax(0, 1fr) 104px 22px; }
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

/**
 * The zones of one kind, always editable (ADR 0082, 0141): name and upper bound per zone, in % FTP
 * for power (with watts beside it when there is an FTP) and in bpm for heart rate; add, remove,
 * reset. The fields read like the profile until they are pointed at or focused. It only changes a
 * draft; the Save bar of the Me page sends it.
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
              <span className="me-zone-bound">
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
                <span className="me-zone-unit" aria-hidden="true">
                  {power ? '%' : 'bpm'}
                </span>
              </span>
            )}
            {power ? (
              <span className="me-zone-absolute" data-testid={ftp !== undefined ? `${kind}-zone-${n}-watts` : undefined}>
                {ftp !== undefined ? formatZoneOverviewLimit(kind, zones, index, ftp, text) : ''}
              </span>
            ) : null}
            <button
              type="button"
              className="me-zone-remove"
              aria-label={text.removeZone(label, n)}
              data-hidden={readOnly ? '' : undefined}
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
          className="me-zone-action"
          disabled={readOnly || zones.length >= MAX_ZONES}
          onClick={() => onChange(withAddedZone(zones, power ? 10 : 5, power ? 100 : 150))}
        >
          <span aria-hidden="true">+ </span>
          {text.addZone(label)}
        </button>
        {defaults ? (
          <button
            type="button"
            className="me-zone-action"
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
