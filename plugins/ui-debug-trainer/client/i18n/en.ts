// SPDX-License-Identifier: AGPL-3.0-or-later

/** The trainer debug HUD's texts in English (ADR 0072): the shape of every language. */
export const en = {
  title: 'Trainer debug',
  mode: 'Mode',
  command: 'Command',
  gear: 'Gear',
  gradient: 'Gradient',
  freewheelRow: 'Freewheel',
  freewheelState: (state: string, load: number, pedals: string, ride: string, command: string) =>
    `${state} · load ${load} % · pedals ${pedals} vs ride ${ride} km/h · command ${command}`,
  compensationRow: 'Compensation',
  compensationState: (applies: boolean, active: boolean, acceleration: string, added: string) =>
    !applies
      ? 'inactive · only with the trainer shifting'
      : active
        ? `active · filtered ${acceleration} m/s² · adds +${added} %`
        : `inactive (no descent or no acceleration) · filtered ${acceleration} m/s²`,
  shiftingRow: 'Shifting',
  zwiftRow: 'Zwift',
  speedRow: 'Speed',
  shifting: (chosen: string, active: string, zwift: string) =>
    `chosen ${chosen} · active ${active} · zwift ${zwift}`,
  physical: (ratio: string, mass: string) => `sent ratio ${ratio} · ${mass} kg`,
  rideOnSent: (versioned: boolean) => `RideOn sent${versioned ? ' (8 bytes)' : ''}`,
  rideOnAnswered: 'RideOn answered',
  riding: (power: number, cadence: number, raw: number | undefined) =>
    `trainer ${power} W · ${cadence} rpm · raw speed ${raw ?? '–'}`,
  sourceRow: 'Speed source',
  fromZwift: (unit: string, note: string) => `Zwift, read as ${unit} (${note})`,
  integrated: (note: string) => `integrated from power (${note})`,
  unknownPacket: (opCode: number, data: string, reason?: string) =>
    `packet 0x${opCode.toString(16)} ${data}${reason ? ` (${reason})` : ''}`,
  speeds: (virtual: string, trainer: string) => `ride ${virtual} · trainer ${trainer} km/h`,
  target: (watts: number) => `target ${watts} W`,
  grade: (percent: string) => `grade ${percent}`,
  wind: (speed: string) => `wind ${speed} m/s`,
  ratio: (ratio: string) => `ratio ${ratio}`,
  roadToTrainer: (road: string, trainer: string) => `road ${road} → trainer ${trainer}`,
};

export type Messages = typeof en;
