// SPDX-License-Identifier: AGPL-3.0-or-later

/** The Strava connection's texts in English (ADR 0072): the shape of every language. */
export const en = {
  /** Why the account is not connected, by the planner's reason. */
  accountReasons: {
    'sign-in-cancelled': 'Sign-in cancelled',
    'sign-in-rejected': 'Sign-in failed. Please try again.',
    'token-rejected': 'Strava no longer accepts this connection.',
    unreachable: 'Strava could not be reached.',
    'rate-limited': 'Strava asks for a pause: too many requests.',
  } as Readonly<Record<string, string>>,
  /** Strava's brand guidelines name the button so. */
  connect: 'Connect with Strava',
  reconnect: 'Reconnect Strava',
  connecting: 'Connecting to Strava…',
  finishSignIn: 'Finish the sign-in in your browser.',
  connectedAs: (athlete?: string) => (athlete ? `Connected as ${athlete}` : 'Connected'),
  notConnected: 'Not connected',
  uploads: 'Your profile comes from here, and finished rides can go there.',
  disconnect: 'Disconnect Strava',
};

export type Messages = typeof en;
