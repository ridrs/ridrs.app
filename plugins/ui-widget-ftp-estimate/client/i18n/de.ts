// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

/** The widget's texts in German (ADR 0072). */
export const de: Messages = {
  title: 'FTP, wenn du jetzt aufhörst',
  result: 'Ergebnis Stufentest',
  unit: 'W',
  step: (step, steps) => `Stufe ${step}/${steps}`,
  change: (watts) => `${watts > 0 ? '+' : watts < 0 ? '−' : '±'}${Math.abs(watts)} W`,
  changeLabel: 'im Vergleich zu deiner FTP',
  running: 'Stufentest',
  target: (watts) => `${watts} W`,
  finished: 'Stufentest beendet',
  yourFtp: 'Deine FTP',
  before: (watts) => `Deine FTP bisher: ${watts} W`,
  adoptLater: 'Übernimm sie, wenn du die Fahrt beendest. Jetzt locker ausrollen.',
  spinDown: 'Jetzt locker ausrollen.',
  continue: 'Weiter',
};
