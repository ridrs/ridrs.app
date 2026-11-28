// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

/** The Me area's texts in German (ADR 0072). */
export const de: Messages = {
  title: 'Ich',
  intro: 'Dein Profil, deine Zonen und deine Fahrten.',
  profile: 'Profil',
  lower: (name: string) => `${name} verringern`,
  raise: (name: string) => `${name} erhöhen`,
  progress: 'Fortschritt und FTP',
  ftp: 'FTP',
  save: 'Speichern',
  discard: 'Verwerfen',
  unsaved: 'Noch nicht gespeichert.',
  weight: 'Gewicht',
  maxHeartRate: 'Max. HF',
  thisDevice: 'ridrs (dieses Gerät)',
  wattsPerKg: (ratio: string) => `${ratio} W/kg.`,
  fromSource: (source: string) => `Von ${source}.`,
  readOnly: (source: string) => `${source} kann hier nicht geändert werden.`,
  weightOnlyWritable: (source: string) => `Auf ${source} kann nur das Gewicht geändert werden.`,
  refused: (source: string, reason: 'read-only' | 'unreachable') =>
    reason === 'read-only'
      ? `${source} kann hier nicht geändert werden.`
      : `${source} war nicht erreichbar: Der Wert bleibt, wie er war.`,
  rideUses: 'Die nächste Fahrt nutzt dein Gewicht; die FTP wird noch nicht genutzt.',
  activities: 'Aktivitäten',
  activitiesSoon: 'Hier stehen bald deine aufgezeichneten Fahrten mit ihren FIT-Dateien.',
  connected: 'Verbundene Dienste',
  zones: 'Trainingszonen',
  powerZones: 'Leistungszonen',
  heartRateZones: 'Herzfrequenzzonen',
  zoneName: (kind: string, n: number) => `${kind} ${n} Name`,
  zoneBound: (kind: string, n: number, unit: string) => `${kind} ${n} Obergrenze (${unit})`,
  zoneDefaultName: (n: number) => `Zone ${n}`,
  zoneAbove: (value: string) => `über ${value}`,
  zoneUpTo: (value: string) => `bis ${value}`,
  addZone: (kind: string) => `${kind} hinzufügen`,
  removeZone: (kind: string, n: number) => `${kind} ${n} entfernen`,
  resetZones: (kind: string) => `${kind} auf Standard zurücksetzen`,
  powerZoneLabel: 'Leistungszone',
  heartRateZoneLabel: 'Herzfrequenzzone',
  zonesNeedFtp: 'Leistungszonen in Watt brauchen eine FTP.',
  zonesNeedLthr: 'Herzfrequenzzonen ergeben sich aus einer Laktatschwellen-Herzfrequenz (LTHF) im Profil.',
  zonesInvalid: (kind: string, reason: string) => `${kind}: ${reason}`,
  zoneReasons: {
    'Only the last zone is open': 'nur die letzte Zone ist offen, jede andere Zone braucht eine Obergrenze.',
    'Upper bounds must rise': 'die Obergrenzen müssen steigen.',
  } as Record<string, string>,
  zoneReasonFallback: 'die Zonen sind nicht gültig.',
};
