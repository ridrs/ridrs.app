// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

/** The top bar's texts in German (ADR 0072). */
export const de: Messages = {
  greeting: {
    morning: 'Guten Morgen',
    afternoon: 'Guten Tag',
    evening: 'Guten Abend',
  },
  question: 'Bereit für deine nächste Fahrt?',
  /** The credits of the next route's picture, as its provider gives them. */
  routeCredits: (author: string, source: string, license: string) =>
    `Foto: ${author}, ${source}, ${license}`,
  /** In place of the credits of a picture made by AI. */
  aiPicture: 'KI-generiertes Bild, kein Foto der Strecke',
};
