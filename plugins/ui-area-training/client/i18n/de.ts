// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

/** The training area's texts in German (ADR 0072). */
export const de: Messages = {
  title: 'Training',
  analyse: (name: string) => `Fahrt analysieren – ${name}`,
  history: {
    map: 'Gefahrene Strecke', expand: 'Karte vergrößern', shrink: 'Karte verkleinern', start: 'Start', finish: 'Ziel',
    title: 'Fahrtanalyse', repeat: 'Erneut fahren', fit: 'FIT exportieren',
    route: 'Nur Strecke', workout: 'Nur Workout', calendar: 'Kalender',
    summary: 'Für diese Fahrt liegt nur die Zusammenfassung des Anbieters vor.',
    loading: 'Aufzeichnung wird gelesen …', failed: 'Die Aufzeichnung konnte nicht gelesen werden.',
    error: 'Aktion fehlgeschlagen. Bitte erneut versuchen.', saved: 'FIT-Datei gespeichert.',
    power: 'Leistung', heartRate: 'Herzfrequenz', cadence: 'Trittfrequenz', speed: 'Geschwindigkeit',
    duration: 'Fahrzeit', distance: 'Distanz', ascent: 'Höhenmeter', average: 'Ø Leistung', load: 'Belastung',
    averages: 'Durchschnitt', chart: 'Fahrtverlauf', cursor: 'Zeitpunkt', target: 'Soll', actual: 'Ist',
    intervals: 'Intervalle', free: 'Keine aufgezeichneten Intervalle.', empty: 'Keine Messwerte',
    peaks: 'Bestleistungen', best: 'Rekord', ride: 'Fahrt', period: 'Dauer', local: 'Auf diesem Gerät',
    pending: 'Vergleiche lokale Fahrten …', incomplete: 'Rekordvergleich unvollständig.',
    reset: 'Ganze Fahrt', recorded: 'Workout mit den damaligen Wattzielen',
  },
  intro:
    'Öffne eine abgeschlossene Fahrt für die Auswertung. Ziehe ein Workout auf einen Tag, um es zu planen, oder in den Papierkorb, um es zu entfernen.',
  pictureCredits: 'Foto: Munbaik Cycling Clothing, Unsplash',
  weekdays: {
    Monday: 'Montag',
    Tuesday: 'Dienstag',
    Wednesday: 'Mittwoch',
    Thursday: 'Donnerstag',
    Friday: 'Freitag',
    Saturday: 'Samstag',
    Sunday: 'Sonntag',
  },
  short: (day: string) => day.slice(0, 2),
  today: 'heute',
  kinds: { rest: 'Ruhetag', note: 'Notiz', outdoor: 'Ausfahrt draußen' },
  previousWeek: 'Vorherige Woche',
  nextWeek: 'Nächste Woche',
  openLarge: 'Große Kalenderansicht öffnen',
  chooseDay: (name: string) => `Tag für ${name} wählen`,
  planHere: 'Hier planen',
  planOn: (day: string) => `Am ${day} planen`,
  cancel: 'Abbrechen',
  thisWeekOnly: 'Der Kalender von ridrs gilt nur für diese Woche: In den Einstellungen lässt sich ein anderer Kalender wählen.',
  back: 'Zurück',
  calendar: 'Kalender',
  thisWeek: 'Diese Woche',
  previousMonth: 'Vorheriger Monat',
  nextMonth: 'Nächster Monat',
  thisMonth: 'Dieser Monat',
  asPlanned: 'wie geplant',
  ridAsPlanned: (plan: string) => `Wie geplant gefahren: ${plan}`,
  dateLocale: 'de-DE',
  exportLater: 'Export in Google-, Apple- und Outlook-Kalender folgt später.',
  workouts: 'Workouts',
  zones: { 'sweet-spot': 'Sweet Spot', 'vo2-max': 'VO2max', endurance: 'Grundlage', recovery: 'Erholung' },
  favourite: (name: string) => `${name} als Favorit`,
  library: 'Workout-Bibliothek',
  planRefused: (source: string, reason: 'read-only' | 'unreachable') =>
    reason === 'read-only'
      ? `${source} kann nicht aus der Bibliothek geändert werden.`
      : `${source} war nicht erreichbar: Es wurde nichts eingeplant.`,
  saving: 'Wird gespeichert…',
  writeFailed: (source: string) => `${source} hat die Änderung nicht angenommen.`,
  removeRefused: (source: string, reason: 'read-only' | 'unreachable') =>
    reason === 'read-only'
      ? `${source} kann hier nicht geändert werden: Es wurde nichts entfernt.`
      : `${source} war nicht erreichbar: Es wurde nichts entfernt.`,
  dropToRemove: 'Zum Entfernen hier ablegen',
  dropToDeleteRide: 'Zum Löschen der Fahrt hier ablegen',
  dropToKeep: (name: string) => `Hier ablegen, um „${name}“ zu deinen Workouts hinzuzufügen`,
  noSteps: (name: string) => `„${name}“ hat keine Schritte: Nur ein strukturiertes Workout kann eines deiner Workouts werden.`,
  kindNoSteps: {
    rest: 'Ein Ruhetag hat keine Schritte: Nur ein strukturiertes Workout kann eines deiner Workouts werden.',
    note: 'Eine Notiz hat keine Schritte: Nur ein strukturiertes Workout kann eines deiner Workouts werden.',
    outdoor: 'Eine Ausfahrt draußen hat keine Schritte: Nur ein strukturiertes Workout kann eines deiner Workouts werden.',
  },
  alreadyKept: (name: string) => `„${name}“ ist schon eines deiner Workouts.`,
  kept: (name: string) => `„${name}“ ist jetzt eines deiner Workouts.`,
  keepRefused: (name: string) => `„${name}“ wurde nicht hinzugefügt: Deine Workouts können auf diesem Gerät nicht geändert werden.`,
  keepFailed: (name: string) => `„${name}“ konnte nicht zu deinen Workouts hinzugefügt werden.`,
  libraryEmpty: 'Deine Quellen haben noch keine Workouts.',
  thisDevice: 'ridrs (dieses Gerät)',
};
