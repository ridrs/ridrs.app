// SPDX-License-Identifier: AGPL-3.0-or-later

/** The Me area's texts in English (ADR 0072): the shape of every language. */
export const en = {
  title: 'Me',
  intro: 'Your profile, your zones and your rides.',
  profile: 'Profile',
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
  wattsPerKg: (ratio: string) => `${ratio} W/kg.`,
  fromSource: (source: string) => `From ${source}.`,
  readOnly: (source: string) => `${source} cannot be changed here.`,
  weightOnlyWritable: (source: string) => `Only weight can be changed on ${source}.`,
  refused: (source: string, reason: 'read-only' | 'unreachable') =>
    reason === 'read-only'
      ? `${source} cannot be changed here.`
      : `${source} could not be reached: the value stays as it was.`,
  rideUses: 'The next ride uses your weight; FTP is not used yet.',
  activities: 'Activities',
  activitiesSoon: 'Your recorded rides with their FIT files will be listed here.',
  connected: 'Connected services',
  zones: 'Training zones',
  powerZones: 'Power zones',
  heartRateZones: 'Heart rate zones',
  zoneName: (kind: string, n: number) => `${kind} ${n} name`,
  zoneBound: (kind: string, n: number, unit: string) => `${kind} ${n} upper bound (${unit})`,
  zoneDefaultName: (n: number) => `Zone ${n}`,
  zoneAbove: (value: string) => `above ${value}`,
  zoneUpTo: (value: string) => `up to ${value}`,
  addZone: (kind: string) => `Add ${kind}`,
  removeZone: (kind: string, n: number) => `Remove ${kind} ${n}`,
  resetZones: (kind: string) => `Reset ${kind} to defaults`,
  powerZoneLabel: 'Power zone',
  heartRateZoneLabel: 'Heart rate zone',
  zonesNeedFtp: 'Power zones in watts need an FTP.',
  zonesNeedLthr: 'Heart rate zones follow from a lactate threshold heart rate (LTHR) in the profile.',
  zonesInvalid: (kind: string, reason: string) => `${kind}: ${reason}`,
  zoneReasons: {
    'Only the last zone is open': 'only the last zone is open, every other zone needs an upper bound.',
    'Upper bounds must rise': 'the upper bounds must rise.',
  } as Record<string, string>,
  zoneReasonFallback: 'the zones are not valid.',
};

export type Messages = typeof en;
