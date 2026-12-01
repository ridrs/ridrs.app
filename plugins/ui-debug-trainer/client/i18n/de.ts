// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

/** The trainer debug HUD's texts in German (ADR 0072). */
export const de: Messages = {
  title: 'Trainer-Debug',
  mode: 'Modus',
  command: 'Befehl',
  gear: 'Gang',
  gradient: 'Steigung',
  freewheelRow: 'Freilauf',
  freewheelState: (state: string, load: number, pedals: string, ride: string, command: string) =>
    `${state} · Last ${load} % · Pedale ${pedals} gegen Fahrt ${ride} km/h · Befehl ${command}`,
  compensationRow: 'Ausgleich',
  compensationState: (applies: boolean, active: boolean, acceleration: string, added: string) =>
    !applies
      ? 'inaktiv · nur bei Schaltung durch den Trainer'
      : active
        ? `aktiv · gefiltert ${acceleration} m/s² · addiert +${added} %`
        : `inaktiv (kein Gefälle oder keine Beschleunigung) · gefiltert ${acceleration} m/s²`,
  shiftingRow: 'Schalten',
  zwiftRow: 'Zwift',
  speedRow: 'Tempo',
  shifting: (chosen: string, active: string, zwift: string) =>
    `gewählt ${chosen} · aktiv ${active} · Zwift ${zwift}`,
  physical: (ratio: string, mass: string) => `gesendet Übersetzung ${ratio} · ${mass} kg`,
  rideOnSent: (versioned: boolean) => `RideOn gesendet${versioned ? ' (8 Bytes)' : ''}`,
  rideOnAnswered: 'RideOn beantwortet',
  riding: (power: number, cadence: number, raw: number | undefined) =>
    `Trainer ${power} W · ${cadence} U/min · Rohtempo ${raw ?? '–'}`,
  sourceRow: 'Tempoquelle',
  fromZwift: (unit: string, note: string) => `Zwift, gelesen als ${unit} (${note})`,
  integrated: (note: string) => `aus Leistung integriert (${note})`,
  unknownPacket: (opCode: number, data: string, reason?: string) =>
    `Paket 0x${opCode.toString(16)} ${data}${reason ? ` (${reason})` : ''}`,
  speeds: (virtual: string, trainer: string) => `Fahrt ${virtual} · Trainer ${trainer} km/h`,
  target: (watts: number) => `Ziel ${watts} W`,
  grade: (percent: string) => `Steigung ${percent}`,
  wind: (speed: string) => `Wind ${speed} m/s`,
  ratio: (ratio: string) => `Übersetzung ${ratio}`,
  roadToTrainer: (road: string, trainer: string) => `Straße ${road} → Trainer ${trainer}`,
};
