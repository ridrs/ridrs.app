// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Span } from '../model.ts';
import type { Messages } from './en.ts';

/** The workout widget's texts in German (ADR 0072). */
export const de: Messages = {
  title: 'Workout',
  freeRide: 'Freie Fahrt',
  maxEffort: 'Maximaler Einsatz',
  heartRate: (bpm: string) => `${bpm} bpm`,
  span: ({ hours, minutes, seconds }: Span) =>
    [hours ? `${hours} Std.` : '', minutes ? `${minutes} Min.` : '', seconds || !(hours || minutes) ? `${seconds} s` : '']
      .filter(Boolean)
      .join(' '),
  untilNext: 'bis zum nächsten Schritt',
  distance: (meters: number) =>
    meters >= 1000 ? `${String(Math.round(meters / 100) / 10).replace('.', ',')} km` : `${Math.round(meters)} m`,
  energy: (kilocalories: number) => `${Math.round(kilocalories)} kcal`,
  left: (time: string) => `noch ${time}`,
  countdown: (seconds: number) => `Nächster Schritt in ${seconds}`,
  done: 'Workout geschafft',
  barLabel: 'Restzeit im Schritt',
  /** "Segments": the list, read out. */
  segmentsLabel: 'Segmente',
  /** "5/10" read out. */
  positionLabel: (at: number, of: number) => `Segment ${at} von ${of}`,
  /** "5×" of a repeat, read out. */
  repeatCount: (count: number | undefined) => (count === undefined ? 'Wiederholt' : `${count}-mal`),
  /** "3/5" of the repeat being ridden, read out. */
  repeatRound: (round: number, count: number | undefined) => (count === undefined ? `Runde ${round}` : `Runde ${round} von ${count}`),
  /** Short HUD footer label before "5/10". */
  step: 'Schritt',
  totalLeft: 'Restzeit im Workout',
  /** The workout's intensity, changed with plus and minus, beside the step in the footer. */
  intensity: 'Intensität',
  /** The workout halted itself: the rider stopped or could not hold the target (ADR 0113). */
  halted: 'Workout angehalten · antreten zum Fortsetzen',
  /** The countdown before the halted workout runs again. */
  haltCountdown: (seconds: number) => `Weiter in ${seconds}`,
  /** The countdown waits for the cadence. */
  haltWaiting: 'Schneller treten · ab 55 rpm',
};
