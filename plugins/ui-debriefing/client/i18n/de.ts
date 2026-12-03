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
  continueRide: 'Weiterfahren',
  finishRide: 'Fahrt beenden',
  workout: 'Workout',
  noWorkout: 'Kein Workout',
  loadWorkout: 'Workout laden',
  changeWorkout: 'Workout wechseln',
  planned: 'Geplant',
  library: 'Bibliothek',
  noWorkouts: 'Noch kein Workout im Angebot.',
  route: 'Strecke',
  freeRide: 'Freie Fahrt',
  changeRoute: 'Strecke wechseln',
  notDownloaded: 'Nicht auf diesem Gerät',
  refusal: {
    'no-ftp':
      'Dieses Workout ist in % deiner FTP angegeben, und in deinem Profil steht noch keine FTP. Trage zuerst deine FTP im Profil ein.',
    'no-power-zones':
      'Dieses Workout ist in Leistungszonen angegeben, und in deinem Profil gibt es noch keine. Lege zuerst deine Zonen im Profil fest.',
  },
  finished: 'Fahrt beendet',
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
