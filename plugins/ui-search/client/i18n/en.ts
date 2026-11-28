// SPDX-License-Identifier: AGPL-3.0-or-later

/** The search's texts in English (ADR 0072): the shape of every language. */
export const en = {
  title: 'Search',
  intro: 'One search for routes and workouts.',
  field: 'Search',
  placeholder: 'Route or workout',
  kinds: 'Kinds',
  kindsPlural: { route: 'Routes', workout: 'Workouts' },
  kindSingular: { route: 'Route', workout: 'Workout' },
  later: 'Filters by duration, TSS, zone, gradient and country, and sorting, come later.',
  nothing: 'Nothing found.',
  recent: 'Recent searches',
};

export type Messages = typeof en;
