// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

/** The Strava connection's texts in German (ADR 0072). */
export const de: Messages = {
  accountReasons: {
    'sign-in-cancelled': 'Anmeldung abgebrochen',
    'sign-in-rejected': 'Anmeldung fehlgeschlagen. Bitte versuche es noch einmal.',
    'token-rejected': 'Strava akzeptiert diese Verbindung nicht mehr.',
    unreachable: 'Strava war nicht erreichbar.',
    'rate-limited': 'Strava bittet um eine Pause: zu viele Anfragen.',
  },
  connect: 'Mit Strava verbinden',
  reconnect: 'Strava erneut verbinden',
  connecting: 'Verbinde mit Strava…',
  finishSignIn: 'Schließe die Anmeldung in deinem Browser ab.',
  connectedAs: (athlete?: string) => (athlete ? `Verbunden als ${athlete}` : 'Verbunden'),
  notConnected: 'Nicht verbunden',
  uploads: 'Dein Profil kommt von hier, und fertige Fahrten können dorthin.',
  disconnect: 'Strava trennen',
};
