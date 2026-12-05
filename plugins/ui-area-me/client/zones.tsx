// SPDX-License-Identifier: AGPL-3.0-or-later

import { buttonClass } from '@ridrs/ui-preview';
import {
  type AthleteProfile,
  type HeartRateZones,
  type PowerZones,
  powerZonesSchema,
  zoneGaugeCapability,
} from '@ridrs/contracts';
import { localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages } from '@ridrs/ui-sdk/react';
import {
  type RecognizedZones,
  recognizeZones,
  replacesOwnBounds,
  withZoneEnd,
  withZoneShare,
  type ZoneKind,
  zoneEndRange,
  zoneEndShare,
  zoneEnds,
  zoneModelsOf,
  zonesOfModel,
} from '@ridrs/workout';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';
import { Section } from './parts.tsx';
import type { AthleteProfileAccess } from './profile.ts';
import { EndField, NumberField, ShareField } from './fields.tsx';

type Zones = PowerZones | HeartRateZones;
type Language = Parameters<typeof localizeNumber>[1];
export type { ZoneKind };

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

/** The fewest zones a list may have, so that one has a bound. */
export const MIN_ZONES = 2;

/**
 * The zones set to `count` (ADR 0142): more zones are added above, each `step` over the bound below
 * (`first` without one); fewer drop the highest, and the one below them becomes the open one.
 */
export function withZoneCount(zones: Zones, count: number, step: number, first: number): Zones {
  const wanted = Math.min(MAX_ZONES, Math.max(MIN_ZONES, Math.round(count)));
  let next = zones;
  while (next.length < wanted) next = withAddedZone(next, step, first);
  while (next.length > wanted) next = withoutZone(next, next.length - 1);
  return next;
}

/** A zone as shown: its label (Z1, Z5a) and its colour. */
export interface ScaleZone {
  readonly label: string;
  readonly color: string;
}

/**
 * How a list of zones is shown: its model, the label and colour of each zone, and where each zone
 * but the last ends, in watts or bpm. Power zones without an FTP have no watts: their ends are
 * shown in % FTP and cannot be typed.
 */
export interface ZoneView {
  readonly kind: ZoneKind;
  readonly zones: Zones;
  readonly recognized: RecognizedZones;
  readonly scale: readonly ScaleZone[];
  readonly ends: readonly number[];
  readonly unit: string;
  /** Whether the ends are whole watts or bpm, which can be typed. */
  readonly absolute: boolean;
  /** Where the model's zones are defined: from the FTP or LTHR of the profile. */
  readonly reference: number | undefined;
}

export function zoneViewOf(kind: ZoneKind, zones: Zones, profile: AthleteProfile | undefined): ZoneView {
  const ftp = profile?.ftp;
  const lthr = profile?.lthr;
  const recognized = recognizeZones(kind, zones, lthr);
  const scale = zones.map((_, index) => ({
    label: recognized.model?.zones[index]?.label ?? `Z${index + 1}`,
    color: zoneColorOf(index + 1, zones.length),
  }));
  const absoluteEnds = zoneEnds(kind, zones, ftp);
  return {
    kind,
    zones,
    recognized,
    scale,
    ends: absoluteEnds ?? zones.slice(0, -1).map((zone) => zone.upTo ?? 0),
    unit: kind === 'heartRate' ? 'bpm' : absoluteEnds ? 'W' : '% FTP',
    absolute: absoluteEnds !== undefined,
    reference: kind === 'power' ? ftp : lthr,
  };
}

/**
 * Where the needle points for zone `index`: the end of its range, so that the dial is lit over the
 * whole zone, or the start of the open last zone. Undefined without watts or bpm.
 */
export function needleOf(view: ZoneView, index: number): number | undefined {
  if (!view.absolute) return undefined;
  const end = view.ends[index];
  if (end !== undefined) return end;
  const below = view.ends[index - 1];
  return below === undefined ? undefined : below + 1;
}

const oneDecimal = (value: number, language: Language) => localizeNumber(String(Math.round(value * 10) / 10), language);

/** The range of zone `index`: "up to 137 W", "138–187 W", "from 376 W". */
export function zoneRange(view: ZoneView, index: number, text: Messages, language: Language): string {
  const fmt = (value: number) => (view.absolute ? String(value) : oneDecimal(value, language));
  const end = view.ends[index];
  const below = view.ends[index - 1];
  if (end === undefined) {
    if (below === undefined) return '';
    return view.absolute ? text.zoneFrom(fmt(below + 1), view.unit) : text.zoneAbove(`${fmt(below)} ${view.unit}`);
  }
  if (below === undefined) return text.zoneUpTo(`${fmt(end)} ${view.unit}`);
  return view.absolute ? text.zoneRangeOf(fmt(below + 1), fmt(end), view.unit) : text.zoneUpTo(`${fmt(end)} ${view.unit}`);
}

/**
 * The ride's dial for these zones (ADR 0142), drawn by whichever plugin provides `ui.zone-gauge`
 * (the gauge HUD); without one, nothing is shown.
 */
export function RideGauge({
  ctx,
  kind,
  zones,
  profile,
  value,
}: {
  readonly ctx: UiContext;
  readonly kind: ZoneKind;
  readonly zones: Zones;
  readonly profile: AthleteProfile | undefined;
  /** Where the needle points; the FTP or LTHR when not given. */
  readonly value?: number | undefined;
}) {
  const place = useRef<HTMLDivElement>(null);
  const handle = useRef<ReturnType<typeof ctx.render<typeof zoneGaugeCapability>>>(undefined);
  const [available, setAvailable] = useState(false);
  const input = useMemo(
    () => ({
      kind,
      athlete: {
        ...(profile?.ftp !== undefined ? { ftp: profile.ftp } : {}),
        ...(profile?.lthr !== undefined ? { lthr: profile.lthr } : {}),
        ...(profile?.maxHeartRate !== undefined ? { maxHeartRate: profile.maxHeartRate } : {}),
        ...(kind === 'power' ? { powerZones: zones } : { heartRateZones: zones }),
      },
      ...(value !== undefined ? { value: Math.max(0, value) } : {}),
    }),
    [kind, zones, profile?.ftp, profile?.lthr, profile?.maxHeartRate, value],
  );
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    const container = place.current;
    if (!container) return undefined;
    try {
      const drawing = ctx.render(zoneGaugeCapability, container, latest.current);
      handle.current = drawing;
      const stop = drawing.onAvailability(setAvailable);
      return () => {
        stop();
        drawing.release();
        handle.current = undefined;
      };
    } catch (error) {
      ctx.logger.warn(`The zone gauge could not be drawn: ${String(error)}`);
      return undefined;
    }
  }, [ctx]);
  useEffect(() => {
    try {
      handle.current?.update(input);
    } catch (error) {
      ctx.logger.warn(`The zone gauge refused its input: ${String(error)}`);
    }
  }, [ctx, input]);
  return <div ref={place} className="me-ride-gauge" data-available={available} data-testid={`${kind}-ride-gauge`} />;
}

/**
 * The zones of one kind on the overview (ADR 0142), in two columns: the ride's dial and the zones as
 * a read-only table. The one Edit of Me sits in its header.
 */
export function ZonesOverview({
  ctx,
  kind,
  profile,
  onEnterReference,
}: {
  readonly ctx: UiContext;
  readonly kind: ZoneKind;
  readonly profile: AthleteProfile | undefined;
  readonly onEnterReference: () => void;
}) {
  const text = useMessages(ctx, messages);
  const power = kind === 'power';
  const zones = power ? profile?.powerZones : profile?.heartRateZones;
  const heading = power ? text.powerZones : text.heartRateZones;
  const view = zones ? zoneViewOf(kind, zones, profile) : undefined;
  const missing = power ? profile?.ftp === undefined : profile?.lthr === undefined;
  // The row pointed at: where the dial's needle points.
  const [pointed, setPointed] = useState<number>();
  const active = zones && pointed !== undefined && pointed < zones.length ? pointed : undefined;
  return (
    <Section heading={heading} testId={`${kind}-zones-overview`}>
      {view && zones ? (
        <div className="me-zone-overview">
          <RideGauge
            ctx={ctx}
            kind={kind}
            zones={zones}
            profile={profile}
            value={active === undefined ? undefined : needleOf(view, active)}
          />
          <div className="me-zone-overview-table">
            <ZoneTableView ctx={ctx} view={view} active={active} onActive={setPointed} />
          </div>
        </div>
      ) : null}
      {missing ? (
        <div className="me-prompt" data-testid={power ? 'zones-need-ftp' : 'zones-need-lthr'}>
          <p>{power ? text.powerZonesNeedFtp : text.heartRateZonesNeedLthr}</p>
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={onEnterReference}>
            {power ? text.enterFtp : text.enterLthr}
          </button>
        </div>
      ) : null}
      {!view && !missing ? <p className="me-note">{text.noZones}</p> : null}
    </Section>
  );
}

/** The zones of the overview as a table, read only (ADR 0142): zone, name and range with its unit. */
function ZoneTableView({
  ctx,
  view,
  active,
  onActive,
}: {
  readonly ctx: UiContext;
  readonly view: ZoneView;
  /** The zone pointed at, marked; undefined for none. */
  readonly active?: number | undefined;
  readonly onActive?: (index: number | undefined) => void;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const unconfigured = view.recognized.model?.unconfigured;
  return (
    <div
      className="me-zone-table"
      role="table"
      aria-label={text.zoneList}
      data-columns="overview"
      onPointerLeave={() => onActive?.(undefined)}
    >
      <div className="me-zone-head" role="row">
        <span role="columnheader" className="me-zone-col-zone">
          {text.columnZone}
        </span>
        <span role="columnheader">{text.columnName}</span>
        <span role="columnheader" className="me-zone-col-range">
          {text.columnRangeIn(view.unit)}
        </span>
      </div>
      {view.zones.map((zone, index) => (
        <div
          // Zones are positions on the scale, not items with an identity of their own.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          key={index}
          className="me-zone"
          role="row"
          style={{ '--zone-color': view.scale[index]?.color } as CSSProperties}
          data-active={active === index ? '' : undefined}
          data-end={view.absolute ? view.ends[index] : zone.upTo}
          onPointerEnter={() => onActive?.(index)}
        >
          <span role="cell" className="me-zone-col-zone">
            <span className="me-zone-swatch" aria-hidden="true" />
            <span className="me-zone-number">{view.scale[index]?.label}</span>
          </span>
          <span role="cell" className="me-zone-plain">
            {zone.name ?? text.zoneDefaultName(index + 1)}
          </span>
          <span role="cell" className="me-zone-range me-zone-col-range">
            {zoneRange(view, index, text, language)}
          </span>
        </div>
      ))}
      {unconfigured ? (
        <div className="me-zone me-zone-unconfigured" role="row">
          <span role="cell" className="me-zone-col-zone">
            <span className="me-zone-swatch" aria-hidden="true" />
            <span className="me-zone-number">{unconfigured.label}</span>
          </span>
          <span role="cell" className="me-zone-plain">
            {unconfigured.name}
          </span>
          <span role="cell" className="me-zone-range me-zone-col-range">
            {text.notConfigured}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The zone model of the editor as a list (ADR 0142): the models of its kind, and "Custom zones"
 * while the zones are no model's. Choosing a model puts its zones into the draft at once; Cancel
 * brings the old ones back. A model without its reference (an LTHR) cannot be chosen.
 */
function ModelSelect({
  ctx,
  kind,
  label,
  view,
  profile,
  disabled,
  onChoose,
}: {
  readonly ctx: UiContext;
  readonly kind: ZoneKind;
  readonly label: string;
  readonly view: ZoneView | undefined;
  readonly profile: AthleteProfile | undefined;
  readonly disabled: boolean;
  readonly onChoose: (zones: Zones) => void;
}) {
  const text = useMessages(ctx, messages);
  const models = zoneModelsOf(kind);
  const current = view?.recognized.model?.id ?? 'custom';
  return (
    <span className="me-model-select">
      <select
        aria-label={label}
        value={current}
        disabled={disabled}
        onChange={(event) => {
          const model = models.find((candidate) => candidate.id === event.target.value);
          const zones = model ? zonesOfModel(model, profile?.lthr) : undefined;
          if (zones) onChoose(zones);
        }}
      >
        {current === 'custom' ? (
          <option value="custom" disabled>
            {text.customModel}
          </option>
        ) : null}
        {models.map((model) => (
          <option key={model.id} value={model.id} disabled={zonesOfModel(model, profile?.lthr) === undefined}>
            {model.title}
          </option>
        ))}
      </select>
      <span className="me-model-select-chevron" aria-hidden="true" />
    </span>
  );
}

/**
 * The zones of one kind in the editor of Me (ADR 0142), kept plain: the heading with the model's
 * state, the zone model as a list with the number of zones and the reference beside it, and the
 * zones as a table of plain fields: name, the range with the field of where the zone ends, and
 * that end's share of the FTP or LTHR. The number of zones is a field beside the model. `zones` are the zones shown: the draft's, else the saved ones moved with a
 * new LTHR in the draft. Reset to default puts the recognized model's own bounds back, never another
 * model's.
 */
export function ZonesEditorSection({
  ctx,
  kind,
  access,
  profile,
  zones,
  onEnterReference,
}: {
  readonly ctx: UiContext;
  readonly kind: ZoneKind;
  readonly access: AthleteProfileAccess;
  /** The profile with the draft's values, so that watts and bpm follow a changed FTP or LTHR. */
  readonly profile: AthleteProfile | undefined;
  readonly zones: Zones | undefined;
  readonly onEnterReference: () => void;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const { canWrite, change } = access;
  const power = kind === 'power';
  const field = power ? 'powerZones' : 'heartRateZones';
  const heading = power ? text.powerZones : text.heartRateZones;
  const label = power ? text.powerZoneLabel : text.heartRateZoneLabel;
  const writable = canWrite(field);
  const view = zones ? zoneViewOf(kind, zones, profile) : undefined;
  const model = view?.recognized.model;
  const status = view?.recognized.status;
  const defaults = model ? zonesOfModel(model, profile?.lthr) : undefined;
  const problem = zones ? zonesProblem(zones) : undefined;
  const set = (next: Zones) => change({ [field]: next });
  const missing = power ? profile?.ftp === undefined : profile?.lthr === undefined;
  const referenceName = power ? text.ftp : text.lthr;
  const reference =
    view?.reference === undefined
      ? text.referenceMissing(referenceName)
      : text.referenceOf(referenceName, `${view.reference} ${power ? 'W' : 'bpm'}`);
  const shares = view !== undefined && view.absolute && view.reference !== undefined;

  const rename = (index: number, name: string) =>
    zones &&
    set(
      zones.map((zone, i) => {
        if (i !== index) return zone;
        const { name: _name, ...rest } = zone;
        return name ? { ...rest, name } : rest;
      }),
    );

  return (
    <section className="me-ed-section" data-testid={`${kind}-zones-editor`}>
      <div className="me-ed-section-head">
        <h2 className="me-ed-h">{heading}</h2>
        {status ? (
          <span className="me-chip" data-status={status} data-testid={`${kind}-model-status`}>
            {text.modelStatus[status]}
          </span>
        ) : null}
      </div>
      <div className="me-ed-model" data-testid={`${kind}-model`}>
        <ModelSelect
          ctx={ctx}
          kind={kind}
          label={text.zoneModelOf(heading)}
          view={view}
          profile={profile}
          disabled={!writable || !zones}
          onChoose={set}
        />
        {zones ? (
          <span className="me-ed-count">
            <NumberField
              value={zones.length}
              unit={text.zonesUnit}
              label={text.zoneCountOf(heading)}
              step={1}
              first={zones.length}
              min={MIN_ZONES}
              max={MAX_ZONES}
              disabled={!writable}
              testId={`${kind}-zone-count`}
              onChange={(count) => set(withZoneCount(zones, count, power ? 10 : 5, power ? 100 : 150))}
            />
          </span>
        ) : null}
        {view ? (
          <span className="me-ed-model-meta" data-testid={`${kind}-reference`}>
            {reference}
          </span>
        ) : null}
      </div>
      {missing ? (
        <p className="me-ed-hint" data-testid={power ? 'zones-need-ftp' : 'zones-need-lthr'}>
          {power ? text.powerZonesNeedFtp : text.heartRateZonesNeedLthr}{' '}
          <button type="button" className="me-ed-link" onClick={onEnterReference}>
            {power ? text.enterFtp : text.enterLthr}
          </button>
        </p>
      ) : null}
      {writable && replacesOwnBounds(kind, zones, profile?.lthr) ? (
        <p className="me-ed-hint" data-testid="replaces-own">
          {text.replacesOwn}
        </p>
      ) : null}

      {view && zones ? (
        <>
          <div
            className="me-ed-zones"
            role="table"
            aria-label={text.zoneList}
            data-testid={`${kind}-zones`}
            data-shares={shares ? '' : undefined}
          >
            <div className="me-ed-zone me-ed-zone-head" role="row">
              <span role="columnheader">{text.columnZone}</span>
              <span role="columnheader">{text.columnName}</span>
              <span role="columnheader" className="me-ed-num-col">
                {text.columnRangeIn(view.unit)}
              </span>
              {shares ? (
                <span role="columnheader" className="me-ed-num-col">
                  {text.columnShare(referenceName)}
                </span>
              ) : null}
            </div>
            {zones.map((zone, index) => {
              const n = index + 1;
              const end = view.ends[index];
              const share = zoneEndShare(kind, zones, index, view.reference);
              return (
                <div
                  // The list is edited in place and has no ids: the position is the identity.
                  // biome-ignore lint/suspicious/noArrayIndexKey: see above
                  key={index}
                  className="me-zone me-ed-zone"
                  role="row"
                  style={{ '--zone-color': view.scale[index]?.color } as CSSProperties}
                  data-testid={`${kind}-zone-${n}`}
                >
                  <span role="cell" className="me-ed-zone-label">
                    <span className="me-zone-swatch" aria-hidden="true" />
                    {view.scale[index]?.label}
                  </span>
                  <span role="cell">
                    <input
                      className="me-ed-text"
                      aria-label={text.zoneName(label, n)}
                      placeholder={text.zoneDefaultName(n)}
                      maxLength={40}
                      value={zone.name ?? ''}
                      disabled={!writable}
                      onChange={(event) => rename(index, event.target.value)}
                    />
                  </span>
                  <span
                    role="cell"
                    className="me-zone-range me-ed-num-col me-ed-range"
                    data-testid={`${kind}-zone-${n}-range`}
                    data-range={zoneRange(view, index, text, language)}
                  >
                    {view.absolute && end !== undefined ? (
                      <>
                        <span className="me-ed-range-from">
                          {view.ends[index - 1] === undefined ? text.upTo : `${(view.ends[index - 1] ?? 0) + 1} –`}
                        </span>
                        <EndField
                          end={end}
                          range={zoneEndRange(view.ends, index)}
                          unit={view.unit}
                          label={text.zoneBound(label, n, view.unit)}
                          disabled={!writable}
                          onCommit={(value) => set(withZoneEnd(kind, zones, index, value, profile?.ftp))}
                        />
                      </>
                    ) : (
                      zoneRange(view, index, text, language)
                    )}
                  </span>
                  {shares ? (
                    <span role="cell" className="me-ed-num-col">
                      {end === undefined || share === undefined ? (
                        <span className="me-ed-open">–</span>
                      ) : (
                        <ShareField
                          value={share}
                          label={text.zoneShare(label, n, referenceName)}
                          disabled={!writable}
                          onCommit={(percent) => set(withZoneShare(kind, zones, index, percent, view.reference))}
                        />
                      )}
                    </span>
                  ) : null}
                </div>
              );
            })}
            {model?.unconfigured ? (
              <div className="me-zone me-ed-zone me-zone-unconfigured" role="row" data-testid={`${kind}-zone-unconfigured`}>
                <span role="cell" className="me-ed-zone-label">
                  <span className="me-zone-swatch" aria-hidden="true" />
                  {model.unconfigured.label}
                </span>
                <span role="cell" className="me-ed-plain">
                  {model.unconfigured.name}
                </span>
                <span role="cell" className="me-ed-num-col me-ed-open">
                  {text.notConfigured}
                </span>
              </div>
            ) : null}
          </div>
          {model?.unconfigured ? (
            <p className="me-ed-hint">{text.unconfiguredZone(model.unconfigured.label, model.unconfigured.name)}</p>
          ) : null}
          {problem !== undefined ? (
            <p className="me-warn-note" role="status">
              {text.zonesInvalid(label, text.zoneReasons[problem] ?? text.zoneReasonFallback)}
            </p>
          ) : null}
          <div className="me-ed-zone-actions">
            <button
              type="button"
              className={buttonClass('secondary', 'sm')}
              aria-label={text.resetZonesToDefault(heading)}
              disabled={!writable || !defaults || JSON.stringify(defaults) === JSON.stringify(zones)}
              onClick={() => defaults && set(defaults)}
            >
              <span aria-hidden="true">↺</span>
              {text.resetToDefault}
            </button>
          </div>
        </>
      ) : (
        <p className="me-ed-hint">{text.noZones}</p>
      )}
    </section>
  );
}
