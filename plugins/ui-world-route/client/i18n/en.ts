// SPDX-License-Identifier: AGPL-3.0-or-later

/** The route world's texts in English (ADR 0072): the shape of every language. */
export const en = {
  loading: 'Loading the route…',
  cannotRide: (reason: string) => `The route cannot be ridden: ${reason}`,
  complete: 'Route complete',
  road: (title: string) => `The road of ${title}`,
};

export type Messages = typeof en;
