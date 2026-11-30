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
  editorIntro: 'Hersteller, Gänge und Schaltung deines Rads. Erst Speichern übernimmt die Änderungen.',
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
  gears: (count: number, easiest: string, hardest: string) =>
    count === 1 ? `1 Gang, ${easiest}` : `${count} Gänge, ${easiest} bis ${hardest}`,
  manual: {
    paddles: 'Der rechte Hebel schaltet hinten schwerer, der linke leichter; beide zusammen wechseln das Kettenblatt.',
    paddlesOneRing: 'Der rechte Hebel schaltet schwerer, der linke leichter.',
    oneRing: 'Beide Schalthebel schalten hinten.',
  },
  modes: {
    manual: { label: 'Manuell', about: 'Der linke Schalthebel bewegt den Umwerfer, der rechte das Schaltwerk.' },
    'semi-synchro': {
      label: 'Semi-Synchro',
      about: 'Du schaltest vorne; hinten schaltet es von selbst zwei Ritzel in die Gegenrichtung.',
    },
    'full-synchro': {
      label: 'Full-Synchro',
      about: 'Du schaltest nur mit dem rechten Hebel; vorne wechselt es an den Schaltpunkten von selbst.',
    },
    compensating: {
      label: 'Ausgleichend',
      about: 'Beide Hebel wechseln das Kettenblatt; hinten schaltet es von selbst in die Gegenrichtung.',
    },
    sequential: {
      label: 'Sequenziell',
      about: 'Die Hebel schalten durch alle Gänge; das Kettenblatt wechselt von selbst.',
    },
  },
};
