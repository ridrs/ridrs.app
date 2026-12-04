// SPDX-License-Identifier: AGPL-3.0-or-later

import type { HeartRateZones, PowerZones } from '@ridrs/contracts';
import type { TrainingZones } from './zones.ts';

/** Power zones (upper bounds in % FTP) or heart rate zones (upper bounds in bpm), ADR 0082. */
export type ZoneKind = 'power' | 'heartRate';

/** The value a model's zones are shares of: the FTP for power, the LTHR for heart rate. */
export type ZoneReference = 'ftp' | 'lthr';

/**
 * Where a zone of a model ends, in % of the reference (ADR 0142). `below`: the next zone starts at
 * this share ("81–89 %" after "< 81 %"), its first whole value rounded up, so the zone ends one
 * below it. `atMost`: the zone takes everything up to this share and the next starts above it
 * ("> 106 %"). Power zones are kept in % FTP, where both are the same upper bound.
 */
export type ZoneTransition = { readonly below: number } | { readonly atMost: number };

export interface ZoneModelZone {
  /** As the model numbers it: "Z1", "Z5a". */
  readonly label: string;
  readonly name: string;
  /** The share of the reference as the source writes it: "56–75 %". */
  readonly range: string;
}

/** A published zone model: fixed, never changed by the rider (their changes are on the zones). */
export interface ZoneModel {
  readonly id: ZoneModelId;
  readonly kind: ZoneKind;
  readonly title: string;
  readonly reference: ZoneReference;
  /** Where the model is defined. */
  readonly source: string;
  readonly zones: readonly ZoneModelZone[];
  /** One per zone but the last, which is open. */
  readonly transitions: readonly ZoneTransition[];
  /** The model of a profile without zones of its own. */
  readonly isDefault?: true;
  /** A zone of the model that is no share of the reference and is not configured here. */
  readonly unconfigured?: ZoneModelZone;
}

export type ZoneModelId = 'coggan-power' | 'friel-power' | 'coggan-heart-rate' | 'friel-heart-rate';

const zone = (label: string, name: string, range: string): ZoneModelZone => ({
  label,
  name,
  range,
});

/**
 * The zone models ridrs offers (ADR 0142). Their names and shares are the sources' own; ridrs adds
 * no bounds of its own. Joe Friel's revised FTHR method (September 2025) needs the FTHR, which the
 * profile does not hold yet, so it is not offered.
 */
export const ZONE_MODELS: readonly ZoneModel[] = [
  {
    id: 'coggan-power',
    kind: 'power',
    title: 'Coggan / Allen',
    reference: 'ftp',
    source: 'Hunter Allen & Andrew Coggan, Training and Racing with a Power Meter',
    zones: [
      zone('Z1', 'Active Recovery', '< 55 %'),
      zone('Z2', 'Aerobic Endurance', '55–74 %'),
      zone('Z3', 'Tempo', '75–89 %'),
      zone('Z4', 'Threshold', '90–104 %'),
      zone('Z5', 'VO2 Max', '105–120 %'),
      zone('Z6', 'Anaerobic Capacity', '> 120 %'),
    ],
    transitions: [{ below: 55 }, { below: 75 }, { below: 90 }, { below: 105 }, { atMost: 120 }],
    unconfigured: zone('Z7', 'Neuromuscular Power', '15–20 s sprint'),
  },
  {
    id: 'friel-power',
    kind: 'power',
    title: 'Joe Friel – Cycling Power',
    reference: 'ftp',
    source: 'Joe Friel, Quick Guide to Setting Zones (TrainingPeaks)',
    isDefault: true,
    zones: [
      zone('Z1', 'Active Recovery', '≤ 55 %'),
      zone('Z2', 'Endurance', '56–75 %'),
      zone('Z3', 'Tempo', '76–90 %'),
      zone('Z4', 'Threshold', '91–105 %'),
      zone('Z5', 'VO2 Max', '106–120 %'),
      zone('Z6', 'Anaerobic Capacity', '121–150 %'),
      zone('Z7', 'Neuromuscular', '≥ 151 %'),
    ],
    transitions: [
      { atMost: 55 },
      { atMost: 75 },
      { atMost: 90 },
      { atMost: 105 },
      { atMost: 120 },
      { atMost: 150 },
    ],
  },
  {
    id: 'coggan-heart-rate',
    kind: 'heartRate',
    title: 'Coggan – Heart Rate',
    reference: 'lthr',
    source: 'Hunter Allen & Andrew Coggan, Training and Racing with a Power Meter',
    zones: [
      zone('Z1', 'Active Recovery', '≤ 68 %'),
      zone('Z2', 'Endurance', '69–83 %'),
      zone('Z3', 'Tempo', '84–94 %'),
      zone('Z4', 'Lactate Threshold', '95–105 %'),
      zone('Z5', 'VO2 Max', '> 105 %'),
    ],
    transitions: [{ below: 69 }, { below: 84 }, { below: 95 }, { atMost: 105 }],
  },
  {
    id: 'friel-heart-rate',
    kind: 'heartRate',
    title: 'Joe Friel Classic – Cycling HR',
    reference: 'lthr',
    source: 'Joe Friel, Quick Guide to Setting Zones (TrainingPeaks)',
    isDefault: true,
    zones: [
      zone('Z1', 'Active Recovery', '< 81 %'),
      zone('Z2', 'Endurance', '81–89 %'),
      zone('Z3', 'Tempo', '90–93 %'),
      zone('Z4', 'Threshold', '94–99 %'),
      zone('Z5a', 'Super Threshold', '100–102 %'),
      zone('Z5b', 'Aerobic Capacity', '103–106 %'),
      zone('Z5c', 'Anaerobic Capacity', '> 106 %'),
    ],
    transitions: [
      { below: 81 },
      { below: 90 },
      { below: 94 },
      { below: 100 },
      { below: 103 },
      { atMost: 106 },
    ],
  },
];

export function zoneModel(id: ZoneModelId): ZoneModel {
  const model = ZONE_MODELS.find((candidate) => candidate.id === id);
  if (!model) throw new Error(`No zone model "${id}"`);
  return model;
}

export const zoneModelsOf = (kind: ZoneKind): readonly ZoneModel[] =>
  ZONE_MODELS.filter((model) => model.kind === kind);

const percentOf = (transition: ZoneTransition) =>
  'below' in transition ? transition.below : transition.atMost;

/**
 * The last whole bpm of a zone that ends at `transition` of the LTHR: one below the next zone's
 * first bpm, which is the share rounded up; or the share rounded down for `atMost`.
 */
function lastBeatOf(transition: ZoneTransition, lthr: number): number {
  return 'below' in transition
    ? Math.ceil((transition.below * lthr) / 100) - 1
    : Math.floor((transition.atMost * lthr) / 100);
}

/**
 * The zones of a model as the profile keeps them: power in % FTP (no FTP needed), heart rate in
 * whole bpm of the LTHR, undefined without one. Bounds that a very small reference would round
 * onto each other move up by one, so that they always rise.
 */
export function zonesOfModel(
  model: ZoneModel,
  lthr?: number,
): PowerZones | HeartRateZones | undefined {
  if (model.kind === 'heartRate' && (lthr === undefined || !(lthr > 0))) return undefined;
  let previous = 0;
  return model.zones.map(({ name }, index) => {
    const transition = model.transitions[index];
    if (!transition) return { name };
    const bound =
      model.kind === 'power' ? percentOf(transition) : lastBeatOf(transition, lthr as number);
    const upTo = Math.max(bound, previous + 1);
    previous = upTo;
    return { name, upTo };
  });
}

/** The default power zones of a profile: Joe Friel's, in % FTP. */
export function defaultPowerZones(): PowerZones {
  return zonesOfModel(zoneModel('friel-power')) as PowerZones;
}

/** The default heart rate zones of a profile: Joe Friel's classic cycling zones of the LTHR, in bpm. */
export function defaultHeartRateZones(lthr: number): HeartRateZones {
  return zonesOfModel(zoneModel('friel-heart-rate'), lthr) as HeartRateZones;
}

/** How the zones stand to a model: as published, changed by the rider, or no model's. */
export type ZoneModelStatus = 'original' | 'customized' | 'custom';

export interface RecognizedZones {
  /** The model whose zones these are by their number and names; none for `custom`. */
  readonly model?: ZoneModel;
  readonly status: ZoneModelStatus;
}

const sameName = (a: string | undefined, b: string) =>
  (a ?? '').trim().toLowerCase() === b.toLowerCase();

const sameBounds = (a: TrainingZones, b: TrainingZones) =>
  a.length === b.length && a.every((zone, index) => zone.upTo === b[index]?.upTo);

/**
 * The model of a list of zones (ADR 0142): the profile keeps no model, so it is the model whose
 * zones have the same number and names. With the model's own bounds (heart rate: for this LTHR) it
 * is `original`, else `customized`; zones of no model are `custom`.
 */
export function recognizeZones(
  kind: ZoneKind,
  zones: TrainingZones,
  lthr?: number,
): RecognizedZones {
  const model = zoneModelsOf(kind).find(
    (candidate) =>
      candidate.zones.length === zones.length &&
      candidate.zones.every((modelZone, index) => sameName(zones[index]?.name, modelZone.name)),
  );
  if (!model) return { status: 'custom' };
  const own = zonesOfModel(model, lthr);
  return { model, status: own && sameBounds(own, zones) ? 'original' : 'customized' };
}

/** What a model's zones replace: nothing of the rider's when the zones are the model's as published. */
export function replacesOwnBounds(
  kind: ZoneKind,
  zones: TrainingZones | undefined,
  lthr?: number,
): boolean {
  return zones !== undefined && recognizeZones(kind, zones, lthr).status !== 'original';
}

/**
 * The heart rate zones after a change of the LTHR (ADR 0142): a model's zones as published are
 * calculated again from the new LTHR; any others keep their shares of it, rounded to whole bpm and
 * kept rising.
 */
export function heartRateZonesForLthr(
  zones: HeartRateZones,
  from: number,
  to: number,
): HeartRateZones {
  const { model, status } = recognizeZones('heartRate', zones, from);
  if (model && status === 'original') return zonesOfModel(model, to) as HeartRateZones;
  let previous = 0;
  return zones.map((zone) => {
    if (zone.upTo === undefined) return zone;
    const upTo = Math.max(Math.round((zone.upTo * to) / from), previous + 1);
    previous = upTo;
    return { ...zone, upTo };
  });
}

/**
 * The last whole value of each zone but the open last one (ADR 0142): watts for power, from its %
 * FTP rounded down, as the bound is inclusive; bpm for heart rate. The next zone starts one above.
 */
export function zoneEnds(kind: ZoneKind, zones: TrainingZones, ftp?: number): number[] | undefined {
  if (kind === 'power' && (ftp === undefined || !(ftp > 0))) return undefined;
  return zones
    .slice(0, -1)
    .map((zone) =>
      kind === 'power'
        ? Math.floor(((zone.upTo ?? 0) * (ftp as number)) / 100 + 1e-9)
        : Math.round(zone.upTo ?? 0),
    );
}

/**
 * The upper bound that ends zone `index` at the whole value `end` (watts or bpm): for power the
 * share of the FTP rounded up to 0.01 %, which gives `end` back when rounded down.
 */
export function boundOfEnd(kind: ZoneKind, end: number, ftp?: number): number {
  if (kind === 'heartRate') return Math.round(end);
  if (ftp === undefined || !(ftp > 0)) throw new Error('Power zones in watts need an FTP');
  return Math.ceil((Math.round(end) * 10000) / ftp - 1e-9) / 100;
}

/**
 * Zone `index` ending at `end`, kept between its neighbours: at least one above the end of the
 * zone below (or 1), at least one below the end of the zone above. Other zones keep their bounds.
 */
export function withZoneEnd(
  kind: ZoneKind,
  zones: PowerZones | HeartRateZones,
  index: number,
  end: number,
  ftp?: number,
): PowerZones | HeartRateZones {
  const ends = zoneEnds(kind, zones, ftp);
  if (!ends || index < 0 || index >= ends.length || !Number.isFinite(end)) return zones;
  const low = (ends[index - 1] ?? 0) + 1;
  const high = (ends[index + 1] ?? Number.POSITIVE_INFINITY) - 1;
  const kept = Math.min(Math.max(Math.round(end), low), high);
  if (kept === ends[index]) return zones;
  return zones.map((zone, i) =>
    i === index ? { ...zone, upTo: boundOfEnd(kind, kept, ftp) } : zone,
  );
}

/**
 * The share of the reference at which zone `index` ends, in % (ADR 0142): power zones keep it as
 * their bound; heart rate zones end at the bpm nearest to it.
 */
export function zoneEndShare(
  kind: ZoneKind,
  zones: PowerZones | HeartRateZones,
  index: number,
  reference: number | undefined,
): number | undefined {
  const zone = zones[index];
  if (zone?.upTo === undefined || index >= zones.length - 1) return undefined;
  if (kind === 'power') return zone.upTo;
  return reference !== undefined && reference > 0 ? (zone.upTo / reference) * 100 : undefined;
}

/**
 * Zone `index` ending at `percent` of the reference (the FTP or the LTHR), kept between its
 * neighbours as `withZoneEnd` keeps it. A power zone keeps the typed share itself (to 0.01 %),
 * so 92 % stays 92 %; a heart rate zone ends at the bpm nearest to it.
 */
export function withZoneShare(
  kind: ZoneKind,
  zones: PowerZones | HeartRateZones,
  index: number,
  percent: number,
  reference: number | undefined,
): PowerZones | HeartRateZones {
  if (reference === undefined || !(reference > 0) || !Number.isFinite(percent) || percent <= 0)
    return zones;
  if (kind === 'heartRate')
    return withZoneEnd(kind, zones, index, Math.round((percent * reference) / 100));
  const ends = zoneEnds(kind, zones, reference);
  if (!ends || index < 0 || index >= ends.length) return zones;
  const share = Math.round(percent * 100) / 100;
  const end = Math.floor((share * reference) / 100 + 1e-9);
  const { min, max } = zoneEndRange(ends, index);
  if (end < min || end > max) return withZoneEnd(kind, zones, index, end, reference);
  return zones.map((zone, i) => (i === index ? { ...zone, upTo: share } : zone));
}

/** The allowed range of the end of zone `index`, between its neighbours. */
export function zoneEndRange(
  ends: readonly number[],
  index: number,
): { readonly min: number; readonly max: number } {
  return {
    min: (ends[index - 1] ?? 0) + 1,
    max: ends[index + 1] === undefined ? Number.POSITIVE_INFINITY : (ends[index + 1] as number) - 1,
  };
}
