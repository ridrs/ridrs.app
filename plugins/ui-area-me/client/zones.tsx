// SPDX-License-Identifier: AGPL-3.0-or-later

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
import { type CSSProperties, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';
import { MeIcon } from './icons.tsx';
import { EditorFrame, Panel, Section } from './parts.tsx';
import type { AthleteProfileAccess } from './profile.ts';
import { EndField, type ScaleZone, ShareField, ZoneScale } from './zone-scale.tsx';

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

/**
 * A zone split in two in its middle (ADR 0142): the lower half keeps the zone's name and colour
 * slot, the upper half follows unnamed with the old end. The open last zone gets a bound `step`
 * above the zone below it (`first` without one), and a new open zone follows. Power bounds are % FTP
 * to one decimal, heart rate bounds whole bpm; a zone too narrow to split stays as it is.
 */
export function withSplitZone(zones: Zones, index: number, kind: ZoneKind, step: number, first: number): Zones {
  const zone = zones[index];
  if (!zone || zones.length >= MAX_ZONES) return zones;
  const below = zones[index - 1]?.upTo;
  const round = (value: number) => (kind === 'power' ? Math.round(value * 10) / 10 : Math.round(value));
  if (zone.upTo === undefined) {
    const bound = round(below === undefined ? first : below + step);
    return [...zones.slice(0, index), { ...zone, upTo: bound }, {}];
  }
  const low = below ?? (kind === 'power' ? 0 : zone.upTo - 2 * step);
  const middle = round((low + zone.upTo) / 2);
  if (middle <= low || middle >= zone.upTo) return zones;
  return [...zones.slice(0, index), { ...zone, upTo: middle }, { upTo: zone.upTo }, ...zones.slice(index + 1)];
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
 * How a list of zones is shown: its model, the label and colour of each zone, and where each zone
 * but the last ends, in watts or bpm. Power zones without an FTP have no watts: their ends are
 * shown in % FTP and cannot be dragged.
 */
export interface ZoneView {
  readonly kind: ZoneKind;
  readonly zones: Zones;
  readonly recognized: RecognizedZones;
  readonly scale: readonly ScaleZone[];
  readonly ends: readonly number[];
  readonly unit: string;
  /** Whether the ends are whole watts or bpm, which the scale can move. */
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

/** The model of the zones in one line: its name, its state, the number of zones and the reference. */
export function ModelSummary({
  ctx,
  view,
  large = false,
}: {
  readonly ctx: UiContext;
  readonly view: Pick<ZoneView, 'kind' | 'recognized' | 'reference' | 'zones'>;
  readonly large?: boolean;
}) {
  const text = useMessages(ctx, messages);
  const shown = view.recognized.model;
  const status = view.recognized.status;
  const referenceName = view.kind === 'power' ? text.ftp : text.lthr;
  const reference =
    view.reference === undefined
      ? text.referenceMissing(referenceName)
      : text.referenceOf(referenceName, `${view.reference} ${view.kind === 'power' ? 'W' : 'bpm'}`);
  const count = view.zones.length;
  return (
    <div className="me-model-text" data-testid={`${view.kind}-model`}>
      {large ? (
        <p className="me-model-title" data-testid={`${view.kind}-model-title`}>
          {shown?.title ?? text.customModel}
        </p>
      ) : null}
      <p className={large ? 'me-model-meta' : 'me-model-line'}>
        {large ? null : <strong data-testid={`${view.kind}-model-title`}>{shown?.title ?? text.customModel}</strong>}
        {status ? (
          <span className="me-chip" data-status={status} data-testid={`${view.kind}-model-status`}>
            {text.modelStatus[status]}
          </span>
        ) : null}
        {shown?.isDefault ? (
          <span className="me-chip" data-tone="muted">
            {text.defaultModel}
          </span>
        ) : null}
        <span>{text.zoneCount(count)}</span>
        <span className="me-dot-sep" data-testid={`${view.kind}-reference`}>
          {reference}
        </span>
        {large && shown ? <span className="me-dot-sep">{text.modelSource(shown.source)}</span> : null}
      </p>
    </div>
  );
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
 * The zones of one kind on the overview (ADR 0142), in three columns: the ride's dial, the zones as
 * a read-only table, and Edit.
 */
export function ZonesOverview({
  ctx,
  kind,
  profile,
  onEdit,
  onEnterReference,
}: {
  readonly ctx: UiContext;
  readonly kind: ZoneKind;
  readonly profile: AthleteProfile | undefined;
  readonly onEdit: () => void;
  readonly onEnterReference: () => void;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const power = kind === 'power';
  const zones = power ? profile?.powerZones : profile?.heartRateZones;
  const heading = power ? text.powerZones : text.heartRateZones;
  const view = zones ? zoneViewOf(kind, zones, profile) : undefined;
  const missing = power ? profile?.ftp === undefined : profile?.lthr === undefined;
  // The row pointed at: where the dial's needle points.
  const [pointed, setPointed] = useState<number>();
  const active = zones && pointed !== undefined && pointed < zones.length ? pointed : undefined;
  const edit = (
    <button type="button" className="me-button me-small me-edit" onClick={onEdit}>
      <MeIcon name="pencil" />
      {power ? text.editPowerZones : text.editHeartRateZones}
    </button>
  );
  return (
    <Section heading={heading} testId={`${kind}-zones-overview`} action={view && zones ? undefined : edit}>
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
          <div className="me-zone-overview-edit">{edit}</div>
        </div>
      ) : null}
      {missing ? (
        <div className="me-prompt" data-testid={power ? 'zones-need-ftp' : 'zones-need-lthr'}>
          <p>{power ? text.powerZonesNeedFtp : text.heartRateZonesNeedLthr}</p>
          <button type="button" className="me-button me-small" onClick={onEnterReference}>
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
  view,
  profile,
  disabled,
  onChoose,
}: {
  readonly ctx: UiContext;
  readonly kind: ZoneKind;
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
        aria-label={text.zoneModel}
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
 * A zone editor (ADR 0142), its own page: the zone model on top with Load zone model, the zones on
 * one scale whose handles set where each zone ends, and the zones as a list with their names.
 * Reset to default puts the recognized model's own bounds back, never another model's.
 */
export function ZonesEditorPage({
  ctx,
  kind,
  access,
  saveRef,
  onEnterReference,
}: {
  readonly ctx: UiContext;
  readonly kind: ZoneKind;
  readonly access: AthleteProfileAccess;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
  readonly onEnterReference: () => void;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const { profile, editor, canWrite, change, reset, close, save, dirty, saving, refusal } = access;
  const power = kind === 'power';
  const field = power ? 'powerZones' : 'heartRateZones';
  const heading = power ? text.powerZones : text.heartRateZones;
  const label = power ? text.powerZoneLabel : text.heartRateZoneLabel;
  const zones = (editor.draft[field] ?? profile?.[field]) as Zones | undefined;
  const writable = canWrite(field);
  const view = zones ? zoneViewOf(kind, zones, profile) : undefined;
  const model = view?.recognized.model;
  const defaults = model ? zonesOfModel(model, profile?.lthr) : undefined;
  const problem = zones ? zonesProblem(zones) : undefined;
  const set = (next: Zones) => change({ [field]: next });
  const missing = power ? profile?.ftp === undefined : profile?.lthr === undefined;
  const referenceName = power ? text.ftp : text.lthr;
  // The zone the rider is at in the table: marked on the bar, and where the dial's needle points.
  const [pointed, setActive] = useState<number>();
  const active = pointed !== undefined && zones && pointed < zones.length ? pointed : undefined;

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
    <EditorFrame
      ctx={ctx}
      eyebrow={`${text.title} / ${text.zones}`}
      heading={heading}
      intro={power ? text.powerZonesIntro : text.heartRateZonesIntro}
      dirty={dirty}
      saving={saving}
      invalid={problem !== undefined}
      readOnlyNote={writable ? undefined : text.readOnly(access.source?.label ?? '')}
      refusalNote={refusal ? text.refused(access.source?.label ?? '', refusal.reason) : undefined}
      resetLabel={text.resetToDefault}
      resetDisabled={!writable || !defaults || JSON.stringify(defaults) === JSON.stringify(zones)}
      saveRef={saveRef}
      onReset={() => defaults && set(defaults)}
      onCancel={close}
      onSave={() => save()}
      testId={`${kind}-zones-editor`}
    >
      {missing ? (
        <div className="me-prompt" data-testid={power ? 'zones-need-ftp' : 'zones-need-lthr'}>
          <p>{power ? text.powerZonesNeedFtp : text.heartRateZonesNeedLthr}</p>
          <button type="button" className="me-button me-small" onClick={onEnterReference}>
            {power ? text.enterFtp : text.enterLthr}
          </button>
        </div>
      ) : null}

      <div className="me-zones-layout">
        <Panel
          heading={text.zoneModel}
          className="me-zones-table-panel"
          testId="zone-model"
          action={
            <ModelSelect
              ctx={ctx}
              kind={kind}
              view={view}
              profile={profile}
              disabled={!writable || !zones}
              onChoose={set}
            />
          }
        >
          {view ? <ModelSummary ctx={ctx} view={view} large /> : <p className="me-note">{text.noZones}</p>}
          {writable && replacesOwnBounds(kind, zones, profile?.lthr) ? (
            <p className="me-note" data-testid="replaces-own">
              {text.replacesOwn}
            </p>
          ) : null}

          {view && zones ? (
            <>
              {view.absolute ? (
                <ZoneScale
                  zones={view.scale}
                  ends={view.ends}
                  unit={view.unit}
                  fromZero={power}
                  name={text.scale(heading)}
                  disabled={!writable}
                  fields={false}
                  active={active}
                  boundLabel={(i) => text.zoneBound(label, i + 1, view.unit)}
                  onEnd={(i, end) => set(withZoneEnd(kind, zones, i, end, profile?.ftp))}
                  testId={`${kind}-scale`}
                />
              ) : null}

              <div
                className="me-zone-table"
                role="table"
                aria-label={text.zoneList}
                data-testid={`${kind}-zones`}
                data-columns={!view.absolute ? 'range' : view.reference !== undefined ? 'shares' : 'ends'}
                onPointerLeave={() => setActive(undefined)}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setActive(undefined);
                }}
              >
                <div className="me-zone-head" role="row">
                  <span role="columnheader" className="me-zone-col-zone">
                    {text.columnZone}
                  </span>
                  <span role="columnheader">{text.columnName}</span>
                  <span role="columnheader" className="me-zone-col-range">
                    {text.columnRange}
                  </span>
                  {view.absolute ? (
                    <span role="columnheader" className="me-zone-col-end">
                      {text.columnEnd}
                    </span>
                  ) : null}
                  {view.absolute && view.reference !== undefined ? (
                    <span role="columnheader" className="me-zone-col-share">
                      {text.columnShare(referenceName)}
                    </span>
                  ) : null}
                  <span role="columnheader" aria-hidden="true" />
                </div>
                {zones.map((zone, index) => {
                  const n = index + 1;
                  const swatch = { '--zone-color': view.scale[index]?.color } as CSSProperties;
                  const end = view.ends[index];
                  const share = zoneEndShare(kind, zones, index, view.reference);
                  return (
                    <div
                      // The list is edited in place and has no ids: the position is the identity.
                      // biome-ignore lint/suspicious/noArrayIndexKey: see above
                      key={index}
                      className="me-zone"
                      role="row"
                      style={swatch}
                      data-active={active === index ? '' : undefined}
                      data-testid={`${kind}-zone-${n}`}
                      onPointerEnter={() => setActive(index)}
                      onFocus={() => setActive(index)}
                    >
                      <span role="cell" className="me-zone-col-zone">
                        <span className="me-zone-swatch" aria-hidden="true" />
                        <span className="me-zone-number">{view.scale[index]?.label}</span>
                      </span>
                      <span role="cell">
                        <input
                          className="me-zone-field"
                          aria-label={text.zoneName(label, n)}
                          placeholder={text.zoneDefaultName(n)}
                          maxLength={40}
                          value={zone.name ?? ''}
                          disabled={!writable}
                          onChange={(event) => rename(index, event.target.value)}
                        />
                      </span>
                      <span role="cell" className="me-zone-range me-zone-col-range" data-testid={`${kind}-zone-${n}-range`}>
                        {zoneRange(view, index, text, language)}
                      </span>
                      {view.absolute ? (
                        <span role="cell" className="me-zone-col-end">
                          {end === undefined ? (
                            <span className="me-zone-open">{text.openEnd}</span>
                          ) : (
                            <EndField
                              end={end}
                              range={zoneEndRange(view.ends, index)}
                              unit={view.unit}
                              label={text.zoneBound(label, n, view.unit)}
                              disabled={!writable}
                              onCommit={(value) => set(withZoneEnd(kind, zones, index, value, profile?.ftp))}
                            />
                          )}
                        </span>
                      ) : null}
                      {view.absolute && view.reference !== undefined ? (
                        <span role="cell" className="me-zone-col-share">
                          {end === undefined || share === undefined ? (
                            <span className="me-zone-open">–</span>
                          ) : (
                            <ShareField
                              value={share}
                              unit="%"
                              title={`% ${referenceName}`}
                              label={text.zoneShare(label, n, referenceName)}
                              disabled={!writable}
                              onCommit={(percent) => set(withZoneShare(kind, zones, index, percent, view.reference))}
                            />
                          )}
                        </span>
                      ) : null}
                      <span role="cell" className="me-zone-tools">
                        <button
                          type="button"
                          className="me-zone-tool"
                          aria-label={text.splitZone(label, n)}
                          title={text.splitZone(label, n)}
                          disabled={!writable || zones.length >= MAX_ZONES}
                          onClick={() => set(withSplitZone(zones, index, kind, power ? 10 : 5, power ? 100 : 150))}
                        >
                          <MeIcon name="split" />
                        </button>
                        <button
                          type="button"
                          title={text.removeZone(label, n)}
                          className="me-zone-remove"
                          aria-label={text.removeZone(label, n)}
                          disabled={!writable || zones.length <= 2}
                          onClick={() => set(withoutZone(zones, index))}
                        >
                          ×
                        </button>
                      </span>
                    </div>
                  );
                })}
                {model?.unconfigured ? (
                  <div className="me-zone me-zone-unconfigured" role="row" data-testid={`${kind}-zone-unconfigured`}>
                    <span role="cell" className="me-zone-col-zone">
                      <span className="me-zone-swatch" aria-hidden="true" />
                      <span className="me-zone-number">{model.unconfigured.label}</span>
                    </span>
                    <span role="cell" className="me-zone-plain">
                      {model.unconfigured.name}
                    </span>
                    <span role="cell" className="me-zone-range me-zone-col-range">
                      {model.unconfigured.range}
                    </span>
                    <span role="cell" className="me-zone-unconfigured-note">
                      {text.notConfigured}
                    </span>
                  </div>
                ) : null}
              </div>
              {model?.unconfigured ? (
                <p className="me-note">{text.unconfiguredZone(model.unconfigured.label, model.unconfigured.name)}</p>
              ) : null}
              {problem !== undefined ? (
                <p className="me-warn-note" role="status">
                  {text.zonesInvalid(label, text.zoneReasons[problem] ?? text.zoneReasonFallback)}
                </p>
              ) : null}
              <div className="me-zone-actions">
                <button
                  type="button"
                  className="me-button me-small"
                  disabled={!writable || zones.length >= MAX_ZONES}
                  onClick={() => set(withAddedZone(zones, power ? 10 : 5, power ? 100 : 150))}
                >
                  <span aria-hidden="true">+</span>
                  {text.addZone(label)}
                </button>
              </div>
            </>
          ) : null}
        </Panel>

        {zones && view ? (
          <Panel heading={text.inRide} className="me-ride-panel">
            <RideGauge
              ctx={ctx}
              kind={kind}
              zones={zones}
              profile={profile}
              value={active === undefined ? undefined : needleOf(view, active)}
            />
            <div className="me-ride-zone" aria-live="polite">
              {active !== undefined ? (
                <>
                  <span
                    className="me-zone-swatch"
                    style={{ '--zone-color': view.scale[active]?.color } as CSSProperties}
                    aria-hidden="true"
                  />
                  <strong>{view.scale[active]?.label}</strong>
                  <span>{zones[active]?.name ?? text.zoneDefaultName(active + 1)}</span>
                  <span className="me-zone-range">{zoneRange(view, active, text, language)}</span>
                </>
              ) : (
                <span className="me-note">{text.previewHint}</span>
              )}
            </div>
          </Panel>
        ) : null}
      </div>

    </EditorFrame>
  );
}
