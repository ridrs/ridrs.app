// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

/** The training plan's texts in German (ADR 0072). */
export const de: Messages = {
  accountReasons: {
    'sign-in-cancelled': 'Anmeldung abgebrochen',
    'sign-in-rejected': 'Anmeldung fehlgeschlagen. Bitte versuche es erneut.',
    'token-rejected': 'intervals.icu akzeptiert diese Verbindung nicht mehr.',
    unreachable: 'intervals.icu war nicht erreichbar.',
    'rate-limited': 'intervals.icu bittet um eine Pause: zu viele Anfragen.',
  },
  reconnect: 'intervals.icu neu verbinden',
  connect: 'intervals.icu verbinden',
  connecting: 'Verbinde mit intervals.icu…',
  finishSignIn: 'Schließe die Anmeldung in deinem Browser ab.',
  connectedAs: (athlete?: string) => (athlete ? `Verbunden als ${athlete}` : 'Verbunden'),
  notConnected: 'Nicht verbunden',
  offline: 'Offline',
  refresh: 'Aktualisieren',
  comesFromHere: 'Von hier kommen deine geplanten Workouts.',
  disconnect: 'intervals.icu trennen',
};
