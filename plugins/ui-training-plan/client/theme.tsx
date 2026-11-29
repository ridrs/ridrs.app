// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The training plan's look is the unified one (docs/design/unified): cards, volt for the action,
 * cyan for information, amber for "warn". `COLORS` names the tokens. Class names carry the
 * plugin's prefix; plugins share no code.
 */
export const COLORS = {
  panel: 'var(--ridrs-card-quiet)',
  line: 'var(--ridrs-line)',
  cyan: 'var(--ridrs-info)',
  lime: 'var(--ridrs-accent)',
  amber: 'var(--ridrs-warn)',
  muted: 'var(--ridrs-text-muted)',
  red: 'var(--ridrs-danger)',
} as const;

const CSS = `
.rt-panel { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; height: 100%;
  padding: 20px; border: 0; border-radius: var(--ridrs-radius); box-shadow: var(--ridrs-edge);
  background: var(--ridrs-card-quiet); font: 500 14px var(--ridrs-font-text);
  color: var(--ridrs-text); }
.rt-caption { display: inline-flex; align-items: center; gap: 8px; color: ${COLORS.muted}; font-size: 13px; }
.rt-hint { color: ${COLORS.muted}; font-size: 13px; }
.rt-warn { color: ${COLORS.amber}; }
.rt-button { padding: 10px 20px; border: 0; border-radius: var(--ridrs-radius); box-shadow: var(--ridrs-edge);
  background: var(--ridrs-surface-raised); color: var(--ridrs-text); font: 500 var(--ridrs-size-body) var(--ridrs-font-text); cursor: pointer; }
.rt-quiet { color: ${COLORS.muted}; }
.rt-spin { display: inline-block; width: 14px; height: 14px; border-radius: 50%;
  border: 2px solid rgb(255 255 255 / .2); border-top-color: ${COLORS.cyan}; animation: rt-spin 1s linear infinite; }
@keyframes rt-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .rt-spin { animation: none; } }
`;

export function TrainingStyles() {
  return <style>{CSS}</style>;
}
