// SPDX-License-Identifier: AGPL-3.0-or-later

/** The widget's texts in English (ADR 0072): the shape of every language. */
export const en = {
  title: 'FTP if you stop now',
  result: 'Ramp test result',
  unit: 'W',
  step: (step: number, steps: number) => `Step ${step}/${steps}`,
  /** The difference to the FTP the ride is ridden with, signed. */
  change: (watts: number) => `${watts > 0 ? '+' : watts < 0 ? '−' : '±'}${Math.abs(watts)} W`,
  changeLabel: 'compared with your FTP',
  /** Before the estimate says anything (ADR 0173). */
  running: 'Ramp test',
  target: (watts: number) => `${watts} W`,
  /** The result over the ride. */
  finished: 'Ramp test finished',
  yourFtp: 'Your FTP',
  before: (watts: number) => `Your FTP so far: ${watts} W`,
  adoptLater: 'Adopt it when you finish the ride. Spin down now.',
  spinDown: 'Spin down now.',
  continue: 'Continue',
};

export type Messages = typeof en;
