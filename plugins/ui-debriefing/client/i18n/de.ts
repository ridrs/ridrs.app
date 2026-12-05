// SPDX-License-Identifier: AGPL-3.0-or-later

import type { TrainingUpload } from '@ridrs/contracts';
import type { Messages } from './en.ts';

const joinList = (names: readonly string[], conjunction: string): string => {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ${conjunction} ${names.at(-1) ?? ''}`;
};

/** The activity menu and debriefing texts in German (ADR 0072, ADR 0108, ADR 0116). */
export const de: Messages = {
  menuTitle: 'Aktivitätsmenü',
  menuSubtitle:
    'Deine Fahrt läuft weiter. Wechsle Workout oder Strecke, sieh dir deine Werte an oder ändere die Einstellungen.',
  locale: 'de-DE',
  backToRide: 'Zurück zur Fahrt',
  close: 'Schließen',
  controls: 'Fahrt steuern',
  summary: 'Die Fahrt bisher',
  finishRide: 'Fahrt beenden',
  workout: 'Workout',
  noWorkout: 'Kein Workout',
  chooseWorkout: 'Workout wählen',
  workoutRunning: 'Strukturiertes Workout',
  planned: 'Geplant',
  library: 'Bibliothek',
  noWorkouts: 'Noch kein Workout im Angebot.',
  route: 'Strecke',
  freeRide: 'Freie Fahrt',
  chooseRoute: 'Strecke wählen',
  notDownloaded: 'Nicht auf diesem Gerät',
  cancel: 'Abbrechen',
  confirm: 'Bestätigen',
  selected: 'Ausgewählt:',
  filter: 'Filter',
  all: 'Alle',
  onDevice: 'Auf diesem Gerät',
  nothingMatches: 'Nichts passt zu deiner Suche.',
  selection: {
    route: { title: 'Strecke wählen', subtitle: 'Deine Fahrt geht mit der gewählten Route weiter.', search: 'Routen suchen' },
    workout: {
      title: 'Workout wählen',
      subtitle: 'Deine Fahrt geht mit dem gewählten Workout weiter.',
      search: 'Workouts suchen',
    },
  },
  withoutRoute: 'Ohne Route fahren',
  withoutWorkout: 'Ohne Trainingsvorgabe fahren',
  aiMark: 'KI',
  aiPictureShort: 'KI-Bild',
  aiExplained: 'KI: KI-generiertes Bild, kein Foto der Strecke',
  refusal: {
    'no-ftp':
      'Dieses Workout ist in % deiner FTP angegeben, und in deinem Profil steht noch keine FTP. Trage zuerst deine FTP im Profil ein.',
    'no-power-zones':
      'Dieses Workout ist in Leistungszonen angegeben, und in deinem Profil gibt es noch keine. Lege zuerst deine Zonen im Profil fest.',
  },
  finished: 'Fahrt beendet',
  power: 'Leistung',
  heartRate: 'Herzfrequenz',
  elevation: 'Höhenmeter',
  zone: (zone: number) => `Z${zone}`,
  powerDistribution: 'Leistungsverteilung',
  heartRateDistribution: 'Herzfrequenzverteilung',
  maximum: 'Max',
  average: 'Ø',
  percent: (percent: string) => `${percent} %`,
  noPowerZones: 'Trage deine FTP im Profil ein, um deine Leistungszonen zu sehen.',
  noPowerData: 'Noch keine Leistungsdaten.',
  noHeartRateZones: 'Trage deine LTHR oder Herzfrequenzzonen im Profil ein, um sie hier zu sehen.',
  noHeartRateData: 'Noch keine Herzfrequenzdaten. Verbinde einen Herzfrequenzsensor, um deine Zonen zu sehen.',
  performance: 'Fahrtverlauf',
  noRideData: 'Noch keine Fahrtdaten.',
  legendPower: 'Leistung (W)',
  legendHeartRate: 'Herzfrequenz (bpm)',
  legendTarget: 'Ziel (W)',
  legendPowerShort: 'Leistung',
  legendHeartRateShort: 'HF',
  legendTargetShort: 'Ziel',
  stats: 'Fahrtwerte',
  averagePower: 'Ø Leistung',
  normalizedPower: 'NP',
  intensityFactor: 'IF',
  trainingLoad: 'TSS',
  energy: 'Energie',
  averageCadence: 'Ø Trittfrequenz',
  distance: 'Distanz',
  time: 'Zeit',
  km: (km: string) => `${km} km`,
  notRecorded: 'Die Fahrt konnte nicht aufgezeichnet werden.',
  and: (names: readonly string[]) => joinList(names, 'und'),
  or: (names: readonly string[]) => joinList(names, 'oder'),
  uploading: (targets: string) => `Wird zu ${targets} hochgeladen…`,
  kept: 'Die Fahrt bleibt auf diesem Gerät.',
  failure: (service: string, reason: NonNullable<TrainingUpload['reason']>): string =>
    ({
      'not-connected': `${service} ist nicht verbunden.`,
      'token-rejected': `${service} bittet dich, die Verbindung zu erneuern.`,
      unreachable: `${service} war nicht erreichbar.`,
      rejected: `${service} hat die Fahrt nicht angenommen.`,
    })[reason],
  uploadFailed: 'Das Hochladen ist fehlgeschlagen.',
  saveUploadsOne: (service: string, athlete?: string) =>
    `Speichern lädt die Fahrt zu ${service} hoch${athlete ? ` als ${athlete}` : ''}.`,
  saveUploadsMany: (services: string) => `Speichern lädt die Fahrt zu ${services} hoch.`,
  saveKeepsAlone: 'Speichern behält die Fahrt auf diesem Gerät.',
  saveKeepsConnect: (services: string) =>
    `Speichern behält die Fahrt auf diesem Gerät. Verbinde ${services} unter Einstellungen → Daten & Verbindungen, um Fahrten hochzuladen.`,
  deleteQuestion: 'Bist du sicher?',
  deleteWarning: 'Diese Fahrt wird unwiderruflich gelöscht.',
  yes: 'Ja',
  no: 'Nein',
  tryAgain: 'Erneut versuchen',
  save: 'Speichern',
  reconnect: (service: string) => `${service} neu verbinden`,
  connect: (service: string) => `${service} verbinden`,
  withoutUpload: 'Ohne Hochladen speichern',
  delete: 'Löschen',
  devices: 'Geräte',
  settings: 'Einstellungen',
  /** The row of Devices and Settings. */
  more: 'Mehr',
};
