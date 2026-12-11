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
};

export type Messages = typeof en;
