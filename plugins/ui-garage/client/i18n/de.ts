// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

/** The garage's texts in German (ADR 0072). */
export const de: Messages = {
  title: 'Garage',
  intro: 'Gewicht, Gänge und Schaltung: die Details, die das Rad zu deinem machen.',
  pictureCredits: 'Foto: Valentin Zickner, Unsplash',
  riding: 'Eine Fahrt läuft: Änderungen gelten ab der nächsten Fahrt.',
  bicycle: 'Fahrrad',
  name: 'Name',
  weight: 'Gewicht',
  lowerWeight: 'Gewicht verringern',
  raiseWeight: 'Gewicht erhöhen',
  drivetrain: 'Antrieb',
  chainrings: (teeth: string) => `Kettenblätter: ${teeth}`,
  cassette: (teeth: string) => `Kassette: ${teeth}`,
  shiftingMode: 'Schaltmodus',
  edit: 'Bearbeiten',
  editDrivetrain: 'Antrieb bearbeiten',
  chainringLine: (teeth: string) => `Kettenblatt: ${teeth}`,
  cogLine: (teeth: string) => `Ritzel: ${teeth}`,
  editor: 'Antrieb einstellen',
  backToGarage: 'Zurück zur Garage',
  groupsetSection: 'Hersteller und Gruppe',
  gearsSection: 'Gänge',
  reset: 'Auf Standard zurücksetzen',
  cancel: 'Abbrechen',
  save: 'Änderungen speichern',
  make: 'Hersteller',
  groupset: 'Gruppe',
  chainringOptions: 'Kettenblätter',
  cassetteOptions: 'Kassette',
  singleSpeed: 'Singlespeed',
  chainring: 'Kettenblatt',
  cog: 'Ritzel',
  lowerChainring: 'Kettenblatt verkleinern',
  raiseChainring: 'Kettenblatt vergrößern',
  lowerCog: 'Ritzel verkleinern',
  raiseCog: 'Ritzel vergrößern',
  manual: {
    paddles:
      'Der rechte Hebel schaltet hinten schwerer, der linke leichter; beide zusammen wechseln das Kettenblatt.',
    paddlesOneRing: 'Der rechte Hebel schaltet schwerer, der linke leichter.',
    oneRing: 'Beide Schalthebel schalten hinten.',
  },
  modes: {
    manual: {
      label: 'Manuell',
      about: 'Der linke Schalthebel bewegt den Umwerfer, der rechte das Schaltwerk.',
    },
    'semi-synchro': {
      label: 'Semi-Synchro',
      about: 'Du schaltest vorne; hinten schaltet es von selbst zwei Ritzel in die Gegenrichtung.',
    },
    'full-synchro': {
      label: 'Full-Synchro',
      about:
        'Du schaltest nur mit dem rechten Hebel; vorne wechselt es an den Schaltpunkten von selbst.',
    },
    compensating: {
      label: 'Ausgleichend',
      about:
        'Beide Hebel wechseln das Kettenblatt; hinten schaltet es von selbst in die Gegenrichtung.',
    },
    sequential: {
      label: 'Sequenziell',
      about: 'Die Hebel schalten durch alle Gänge; das Kettenblatt wechselt von selbst.',
    },
  },
  suitability: {
    heading: 'Setup-Eignung',
    missing: (missing: readonly ('ftp' | 'weight')[]) =>
      missing.length > 1
        ? 'Trag FTP und Gewicht unter Ich ein, um das Klettern zu bewerten.'
        : missing[0] === 'ftp'
          ? 'Trag deine FTP unter Ich ein, um das Klettern zu bewerten.'
          : 'Trag dein Gewicht unter Ich ein, um das Klettern zu bewerten.',
    climbing: {
      heading: 'Klettern',
      ends: ['Moderat', 'Steil'] as readonly [string, string],
      detail: (rpm: string, wkg: string) =>
        `Steilste Steigung bei deiner FTP und ${rpm} U/min, ${wkg} W/kg.`,
      bands: {
        low: 'Für moderate Anstiege; an steilen Rampen fällt deine Trittfrequenz unter 70 U/min.',
        middle:
          'Für die meisten Anstiege bequem; nur die steilsten Rampen bremsen deine Trittfrequenz.',
        high: 'Leicht genug für steile Anstiege bei gleichmäßiger Trittfrequenz.',
      },
    },
    topSpeed: {
      heading: 'Endgeschw.',
      ends: ['Kurz', 'Lang'] as readonly [string, string],
      detail: (rpm: string, gear: string) =>
        `Bei ${rpm} U/min in ${gear}: Übersetzung, keine Geschwindigkeit, die du sicher erreichst.`,
      bands: {
        low: 'Ein kurzer schwerster Gang: bergab und im Sprint trittst du früh ins Leere.',
        middle: 'Genug Übersetzung für schnelles Gruppenfahren und die meisten Abfahrten.',
        high: 'Ein langer schwerster Gang für schnelle Abfahrten und Sprints.',
      },
    },
    range: {
      heading: 'Bandbreite',
      ends: ['Schmal', 'Breit'] as readonly [string, string],
      detail: (easiest: string, hardest: string) => `${easiest} bis ${hardest}.`,
      single: 'Ein Gang: keine Bandbreite.',
      bands: {
        low: 'Eine schmale Bandbreite: wenig Reserve an beiden Enden.',
        middle: 'Eine ausgewogene Bandbreite für gemischtes Gelände.',
        high: 'Eine breite Bandbreite, von steilen Anstiegen bis zu schnellen Abfahrten.',
      },
    },
    steps: {
      heading: 'Gangsprünge',
      ends: ['Groß', 'Fein'] as readonly [string, string],
      detail: (largest: string) =>
        `Median der Sprünge; größter ${largest}. Doppelte Gänge zählen einmal; der Schaltmodus ändert nichts.`,
      single: 'Ein Gang: nichts zu schalten.',
      bands: {
        low: 'Große Sprünge: deine Trittfrequenz ändert sich bei jedem Schalten spürbar.',
        middle: 'Mittlere Stufen; die größeren merkst du.',
        high: 'Feine Stufen: deine Trittfrequenz ändert sich kaum von Gang zu Gang.',
      },
    },
  },
};
