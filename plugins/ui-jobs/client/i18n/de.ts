// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

export const de: Messages = {
  jobs: 'Jobs',
  running: (count: number) => (count === 1 ? '1 Job nicht fertig' : `${count} Jobs nicht fertig`),
  intro:
    'Was die App im Hintergrund tut: Downloads, die Zwischenframes heruntergeladener Videos und das Verschieben der Medien an einen anderen Ort.',
  empty: 'Im Hintergrund läuft nichts.',
  kinds: {
    download: 'Download',
    refine: 'Zwischenframes',
    'move-media': 'Videos und Musik verschieben',
  },
  queued: 'Wartet',
  paused: 'Pausiert',
  pausedForRide: 'Pausiert, solange du fährst',
  done: 'Fertig',
  cancelled: 'Abgebrochen',
  failed: (reason: string | undefined) => (reason ? `Fehlgeschlagen: ${reason}` : 'Fehlgeschlagen'),
  step: (number: number, of: number) => `Abschnitt ${number} von ${of}`,
  percent: (share: number) => `${Math.round(share * 100)} %`,
  pauseLabel: 'Pausieren',
  pause: (title: string) => `Pausieren: ${title}`,
  resumeLabel: 'Fortsetzen',
  resume: (title: string) => `Fortsetzen: ${title}`,
  cancelLabel: 'Abbrechen',
  cancel: (title: string) => `Abbrechen: ${title}`,
  removeLabel: 'Entfernen',
  remove: (title: string) => `Entfernen: ${title}`,
};
