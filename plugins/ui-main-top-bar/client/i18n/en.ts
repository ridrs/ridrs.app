// SPDX-License-Identifier: AGPL-3.0-or-later

/** The top bar's texts in English (ADR 0072): the shape of every language. */
export const en = {
  greeting: {
    morning: 'Good morning',
    afternoon: 'Good afternoon',
    evening: 'Good evening',
  },
  question: 'Ready for your next ride?',
  /** The credits of the next route's picture, as its provider gives them. */
  routeCredits: (author: string, source: string, license: string) => `Photo: ${author}, ${source}, ${license}`,
};

export type Messages = typeof en;
