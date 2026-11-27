// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

export const de: Messages = {
  jobs: 'Jobs',
  running: (count: number) => (count === 1 ? '1 Job läuft' : `${count} Jobs laufen`),
  intro: 'Was die App im Hintergrund tut: Downloads und die Zwischenframes heruntergeladener Videos.',
  empty: 'Im Hintergrund läuft nichts.',
  kinds: { download: 'Download', refine: 'Zwischenframes' },
  queued: 'Wartet',
  paused: 'Pausiert, solange du fährst',
  done: 'Fertig',
  cancelled: 'Abgebrochen',
  failed: (reason: string | undefined) => (reason ? `Fehlgeschlagen: ${reason}` : 'Fehlgeschlagen'),
  step: (number: number, of: number) => `Abschnitt ${number} von ${of}`,
  percent: (share: number) => `${Math.round(share * 100)} %`,
  cancelLabel: 'Abbrechen',
  cancel: (title: string) => `Abbrechen: ${title}`,
  removeLabel: 'Entfernen',
  remove: (title: string) => `Entfernen: ${title}`,
};
