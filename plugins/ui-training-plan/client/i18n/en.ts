// SPDX-License-Identifier: AGPL-3.0-or-later

/** The training plan's texts in English (ADR 0072): the shape of every language. */
export const en = {
  /** Why the account is not connected, by the planner's reason. */
  accountReasons: {
    'sign-in-cancelled': 'Sign-in cancelled',
    'sign-in-rejected': 'Sign-in failed. Please try again.',
    'token-rejected': 'intervals.icu no longer accepts this connection.',
    unreachable: 'intervals.icu could not be reached.',
    'rate-limited': 'intervals.icu asks for a pause: too many requests.',
  } as Readonly<Record<string, string>>,
  reconnect: 'Reconnect intervals.icu',
  connect: 'Connect intervals.icu',
  connecting: 'Connecting to intervals.icu…',
  finishSignIn: 'Finish the sign-in in your browser.',
  connectedAs: (athlete?: string) => (athlete ? `Connected as ${athlete}` : 'Connected'),
  notConnected: 'Not connected',
  offline: 'Offline',
  refresh: 'Refresh',
  comesFromHere: 'Your planned workouts come from here.',
  disconnect: 'Disconnect intervals.icu',
};

export type Messages = typeof en;
