// SPDX-License-Identifier: AGPL-3.0-or-later

/** The search's texts in English (ADR 0072): the shape of every language. */
export const en = {
  title: 'Search',
  intro: 'Choose Routes or Workouts for more filters.',
  field: 'Search',
  placeholder: 'Route or workout',
  kinds: 'Kinds',
  kindsPlural: { route: 'Routes', workout: 'Workouts' },
  kindSingular: { route: 'Route', workout: 'Workout' },
  time: 'Available time', shorter: 'Less time', longer: 'More time', any: 'Any',
  terrain: 'Terrain', flat: 'Flat', hilly: 'Hilly', country: 'Country',
  distance: 'Distance', ascent: 'Ascent', grade: 'Uphill grade',
  history: 'History', ridden: 'Last ridden', fresh: 'Unridden',
  offlineOnly: 'Offline only', offline: 'Available offline', online: 'Not available offline',
  video: 'video', goal: 'Goal', load: 'Load', zone: 'Power zone',
  goals: { recovery: 'Recovery', endurance: 'Endurance', tempo: 'Tempo', 'sweet-spot': 'Sweet spot',
    threshold: 'Threshold', vo2max: 'VO2 max', anaerobic: 'Anaerobic', sprint: 'Sprint', test: 'Test' },
  reset: 'Reset', matches: (n: number) => n === 1 ? '1 result' : `${n} results`,
  more: 'Show more', examples: 'Preview', estimated: 'Estimate at 70 % FTP',
  fallback: 'Catalogue time or estimate at 140 W', noFtp: 'Set your FTP to filter by power zone.',
  limited: 'Local history is incomplete or still loading.',
  countries: { France: 'France', Germany: 'Germany' } as Readonly<Record<string, string>>,
  decimal: (n: number) => n.toFixed(1),
  nothing: 'Nothing found.',
  recent: 'Recent searches',
};

export type Messages = typeof en;
