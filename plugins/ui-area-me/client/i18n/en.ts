// SPDX-License-Identifier: AGPL-3.0-or-later

import type { DataSourceStatus } from '@ridrs/contracts';

/** The Me area's texts in English (ADR 0072): the shape of every language. */
export const en = {
  title: 'Me',
  profile: 'Profile',
  wkg: 'W/kg',
  noZones: 'No zones configured.',
  lower: (name: string) => `Lower ${name}`,
  raise: (name: string) => `Raise ${name}`,
  progress: 'Progress and FTP',
  ftp: 'FTP',
  save: 'Save',
  discard: 'Discard',
  unsaved: 'Not saved yet.',
  weight: 'Weight',
  maxHeartRate: 'Max HR',
  thisDevice: 'ridrs (this device)',
  dataSource: 'Data source',
  dataConnections: 'Data & connections',
  sourceLocal: 'Local',
  sourceStatus: {
    ready: 'Connected',
    offline: 'Offline',
    unavailable: 'Not connected',
    loading: 'Connecting…',
  } as Record<DataSourceStatus, string>,
  wattsPerKg: (ratio: string) => `${ratio} W/kg.`,
  readOnly: (source: string) => `${source} cannot be changed here.`,
  weightOnlyWritable: (source: string) => `Only weight can be changed on ${source}.`,
  refused: (source: string, reason: 'read-only' | 'unreachable') =>
    reason === 'read-only'
      ? `${source} cannot be changed here.`
      : `${source} could not be reached: the value stays as it was.`,
  rideUses: 'The next ride uses your weight; FTP sets your workout targets.',
  zones: 'Training zones',
  powerZones: 'Power zones',
  heartRateZones: 'Heart rate zones',
  zoneName: (kind: string, n: number) => `${kind} ${n} name`,
  zoneBound: (kind: string, n: number, unit: string) => `${kind} ${n} upper bound (${unit})`,
  zoneDefaultName: (n: number) => `Zone ${n}`,
  zoneAbove: (value: string) => `above ${value}`,
  zoneUpTo: (value: string) => `up to ${value}`,
  resetZones: (kind: string) => `Reset ${kind} to defaults`,
  powerZoneLabel: 'Power zone',
  heartRateZoneLabel: 'Heart rate zone',
  zonesNeedFtp: 'Power zones in watts need an FTP.',
  zonesNeedLthr:
    'Heart rate zones follow from a lactate threshold heart rate (LTHR) in the profile.',
  zonesInvalid: (kind: string, reason: string) => `${kind}: ${reason}`,
  zoneReasons: {
    'Only the last zone is open':
      'only the last zone is open, every other zone needs an upper bound.',
    'Upper bounds must rise': 'the upper bounds must rise.',
  } as Record<string, string>,
  zoneReasonFallback: 'the zones are not valid.',
  // The overview and the editors (ADR 0142).
  performance: 'Performance',
  lthr: 'LTHR',
  lthrLong: 'Lactate threshold heart rate',
  maxHeartRateLong: 'Maximum heart rate',
  edit: 'Edit',
  editProfile: 'Edit profile',
  backToMe: 'Back to Me',
  resetToSaved: 'Reset to saved values',
  resetToDefault: 'Reset to default',
  resetZonesToDefault: (kind: string) => `Reset ${kind.toLowerCase()} to default`,
  cancel: 'Cancel',
  saveChanges: 'Save changes',
  performanceIntro: 'The reference values of your zones. Nothing is kept before you save.',
  ftpWindow: 'New FTP from a ride',
  ftpWindowAbout:
    'A ride whose best power over this time gives a higher FTP than yours offers it as your new FTP. Applies from the next ride.',
  ftpWindowFromProvider: (label: string, minutes: number) =>
    `${label} sets ${minutes} min; it applies while it is your profile's source.`,
  minutes: (minutes: number) => `${minutes} min`,
  ftpAbout: 'Functional threshold power. The power zones are shares of it.',
  weightAbout: 'Used for W/kg and for your speed on a climb.',
  lthrAbout:
    'The reference of the heart rate zones. Measure it in a test; ridrs never estimates it.',
  maxHeartRateAbout: 'Measured on the bike. It changes no zones.',
  zoneModel: 'Zone model',
  zonesUnit: 'zones',
  zoneCountOf: (kind: string) => `Number of ${kind.toLowerCase()}`,
  upTo: 'up to',
  zoneModelOf: (kind: string) => `${kind}: zone model`,
  customModel: 'Custom zones',
  modelStatus: { original: 'Original', customized: 'Customized', custom: 'Custom' } as Record<
    'original' | 'customized' | 'custom',
    string
  >,
  defaultModel: 'Default',
  modelSource: (source: string) => `Source: ${source}`,
  unconfiguredZone: (label: string, name: string) =>
    `${label} ${name}: not configured. It is set by a 15–20 s sprint test, not by a share of the FTP.`,
  replacesOwn: 'Choosing a zone model replaces your adjusted bounds.',
  enterFtp: 'Enter FTP',
  enterLthr: 'Enter LTHR',
  powerZonesNeedFtp: 'Enter your FTP to see and set the power zones in watts.',
  heartRateZonesNeedLthr:
    'Enter your lactate threshold heart rate (LTHR): the heart rate models are shares of it. ridrs never estimates it from the maximum heart rate.',
  share: (value: string, reference: string) => `${value} % ${reference}`,
  zoneRangeOf: (from: string, to: string, unit: string) => `${from}–${to} ${unit}`,
  zoneFrom: (from: string, unit: string) => `from ${from} ${unit}`,
  scale: (kind: string) => `${kind} on one scale`,
  zoneList: 'Zones',
  whenSaved: 'When you save',
  impactFtp: (model: string) =>
    `Power zones (${model}) keep their % FTP; their watts follow the new FTP.`,
  impactLthrOriginal: (model: string) =>
    `Heart rate zones (${model}) are calculated again from the new LTHR.`,
  impactLthrKept: (model: string) =>
    `Heart rate zones (${model}) keep their % of the LTHR and move with it.`,
  impactLthrKeptBy: (source: string) => `The heart rate zones stay as ${source} keeps them.`,
  impactMaxHeartRate: 'The maximum heart rate changes no zones.',
  impactNone: 'Nothing changed yet.',
  weightAndHeartRate: 'Weight and heart rate',
  impactLthrDerived: 'The heart rate zones follow from the LTHR (Joe Friel Classic).',
  inRide: 'In the ride',
  zoneShare: (kind: string, n: number, reference: string) =>
    `${kind} ${n} upper bound in % ${reference}`,
  columnZone: 'Zone',
  columnName: 'Name',
  columnRange: 'Range',
  columnRangeIn: (unit: string) => `Range (${unit})`,
  columnShare: (reference: string) => `% ${reference}`,
  openEnd: 'open',
  previewHint: 'Focus or point at a zone: the needle shows where it lies on the dial.',
  powerZonesIntro:
    'Type where each zone ends, in watts or as a share of the FTP, or drag a handle on the bar.',
  heartRateZonesIntro:
    'Type where each zone ends, in bpm or as a share of the LTHR, or drag a handle on the bar.',
  notConfigured: 'not configured',
};

export type Messages = typeof en;
