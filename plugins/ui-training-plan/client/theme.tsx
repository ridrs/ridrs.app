// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The head of intervals.icu's column in the data matrix of the settings (ADR 0132, ADR 0140, ADR 0150):
 * brand mark, green status indicator, the actions as quiet links, cyan for information, amber for
 * warn. Class names carry the plugin's prefix.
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
.rt-panel { display: grid; grid-template-columns: 40px minmax(0, 1fr); align-items: start; gap: 2px 12px;
  font: 500 14px var(--ridrs-font-text); color: var(--ridrs-text); }
.rt-mark { grid-row: span 2; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px;
  background: rgb(0 212 255 / .12); box-shadow: inset 0 0 0 1px rgb(0 212 255 / .28); color: #29c5ff; }
.rt-mark svg { width: 20px; height: 20px; display: block; }
.rt-info { display: contents; }
.rt-caption { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; padding-top: 1px;
  color: ${COLORS.muted}; font-size: 13px; line-height: 1.3; }
.rt-service { color: var(--ridrs-text); font-size: 16px; font-weight: 600; }
.rt-sep { display: none; }
.rt-state { display: inline-flex; align-items: flex-start; gap: 6px; min-width: 0; font-weight: 500; }
.rt-state[data-tone="ok"] { color: var(--ridrs-text); }
.rt-state[data-tone="warn"] { color: ${COLORS.amber}; }
.rt-dot { width: 8px; height: 8px; margin-top: 5px; border-radius: 50%; background: rgb(176 189 209 / .45); flex: none; }
.rt-state[data-tone="ok"] .rt-dot { background: var(--ridrs-ok); box-shadow: 0 0 8px rgb(61 220 132 / .6); }
.rt-state[data-tone="warn"] .rt-dot { background: ${COLORS.amber}; }
.rt-hint { grid-column: 2; color: ${COLORS.muted}; font-size: 12.5px; line-height: 1.35; }
.rt-warn { color: ${COLORS.amber}; }
.rt-actions { grid-column: 1 / -1; display: flex; align-items: center; gap: 0 12px; flex-wrap: wrap; padding-top: 4px; }
.rt-button { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 2px 0;
  border: 0; background: none; color: ${COLORS.muted}; font: 500 13px var(--ridrs-font-text);
  text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.rt-button.rt-primary { padding: 6px 12px; border-radius: var(--ridrs-radius-sm); box-shadow: var(--ridrs-edge);
  background: rgb(255 255 255 / .08); color: var(--ridrs-text); text-decoration: none; }
.rt-button:disabled { opacity: .45; cursor: default; }
.rt-chevron { width: 14px; height: 14px; opacity: .85; }
.rt-spin { display: inline-block; width: 14px; height: 14px; border-radius: 50%;
  border: 2px solid rgb(255 255 255 / .2); border-top-color: ${COLORS.cyan}; animation: rt-spin 1s linear infinite; }
@keyframes rt-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .rt-spin { animation: none; } }
`;

export function TrainingStyles() {
  return <style>{CSS}</style>;
}
