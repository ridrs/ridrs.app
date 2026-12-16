// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

/** The search's texts in German (ADR 0072). */
export const de: Messages = {
  title: 'Suche',
  intro: 'Wähle Routen oder Workouts für weitere Filter.',
  field: 'Suche',
  placeholder: 'Route oder Workout',
  kinds: 'Arten',
  kindsPlural: { route: 'Routen', workout: 'Workouts' },
  kindSingular: { route: 'Route', workout: 'Workout' },
  time: 'Verfügbare Zeit', shorter: 'Weniger Zeit', longer: 'Mehr Zeit', any: 'Egal',
  terrain: 'Profil', flat: 'Flach', hilly: 'Hügelig', country: 'Land',
  distance: 'Distanz', ascent: 'Höhenmeter', grade: 'Ø bergauf',
  history: 'Verlauf', ridden: 'Zuletzt gefahren', fresh: 'Ungefahren',
  offlineOnly: 'Nur offline verfügbar', offline: 'Offline verfügbar', online: 'Nicht offline verfügbar',
  video: 'Video', goal: 'Trainingsziel', load: 'Belastung', zone: 'Leistungszone',
  goals: { recovery: 'Erholung', endurance: 'Grundlage', tempo: 'Tempo', 'sweet-spot': 'Sweet Spot',
    threshold: 'Schwelle', vo2max: 'VO2max', anaerobic: 'Anaerob', sprint: 'Sprint', test: 'Test' },
  reset: 'Zurücksetzen', matches: (n) => n === 1 ? '1 Treffer' : `${n} Treffer`,
  more: 'Mehr anzeigen', examples: 'Vorschau', estimated: 'Schätzung bei 70 % FTP',
  fallback: 'Katalogzeit oder Schätzung bei 140 W', noFtp: 'Hinterlege deine FTP für den Zonenfilter.',
  limited: 'Der lokale Verlauf ist unvollständig oder wird noch geladen.',
  countries: { France: 'Frankreich', Germany: 'Deutschland', Italy: 'Italien', Switzerland: 'Schweiz',
    Austria: 'Österreich', Spain: 'Spanien', Belgium: 'Belgien', Netherlands: 'Niederlande',
    'United Kingdom': 'Vereinigtes Königreich', 'United States': 'USA' },
  decimal: (n) => n.toFixed(1).replace('.', ','),
  nothing: 'Nichts gefunden.',
  recent: 'Letzte Suchen',
};
