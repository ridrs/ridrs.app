// SPDX-License-Identifier: AGPL-3.0-or-later

export { VideoTurnControls } from './junction-buttons.tsx';
export * from './junction-choice.ts';
export { isTurnRoundKey } from './turn-round-key.ts';
export { Preloads, type TurnTarget, useTurns } from './turns.ts';

/** Shared glass button for skipping the lead-in or a gap in a ride video. */
export const RIDE_SKIP_STYLE = {
  height: 56,
  padding: '0 24px',
  border: 0,
  borderRadius: 28,
  background: 'var(--ridrs-card-quiet)',
  boxShadow: 'var(--ridrs-edge), var(--ridrs-shadow)',
  color: 'var(--ridrs-text)',
  font: '600 16px var(--ridrs-font-text)',
  cursor: 'pointer',
} as const;
