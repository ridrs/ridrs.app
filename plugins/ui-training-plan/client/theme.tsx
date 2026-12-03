// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The training plan's connection card in the settings (ADR 0132, ADR 0140): horizontal navy card, brand mark, green
 * status indicator, cyan for information, amber for warn. Class names carry the plugin's prefix.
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
.rt-panel { container: rt-card / inline-size; display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto; align-items: center; gap: 14px; height: 100%;
  padding: 14px 18px; border: 0; border-radius: var(--ridrs-radius); box-shadow: var(--ridrs-edge);
  background: linear-gradient(160deg, #16243d, #0c1424) #0f192c;
  font: 500 14px var(--ridrs-font-text); color: var(--ridrs-text); }
.rt-mark { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 10px;
  background: rgb(0 212 255 / .12); box-shadow: inset 0 0 0 1px rgb(0 212 255 / .28); color: #29c5ff; }
.rt-mark svg { width: 22px; height: 22px; display: block; }
.rt-info { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.rt-caption { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px;
  color: ${COLORS.muted}; font-size: 13px; line-height: 1.3; }
.rt-service { color: var(--ridrs-text); font-size: 15px; font-weight: 600; }
.rt-sep { color: ${COLORS.muted}; }
.rt-state { display: inline-flex; align-items: center; gap: 6px; font-weight: 500; }
.rt-state[data-tone="ok"] { color: var(--ridrs-ok); }
.rt-state[data-tone="warn"] { color: ${COLORS.amber}; }
.rt-dot { width: 8px; height: 8px; border-radius: 50%; background: rgb(176 189 209 / .45); flex: none; }
.rt-state[data-tone="ok"] .rt-dot { background: var(--ridrs-ok); box-shadow: 0 0 8px rgb(61 220 132 / .6); }
.rt-state[data-tone="warn"] .rt-dot { background: ${COLORS.amber}; }
.rt-hint { color: ${COLORS.muted}; font-size: 12.5px; line-height: 1.35; }
.rt-warn { color: ${COLORS.amber}; }
.rt-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rt-button { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 7px 14px;
  border: 0; border-radius: var(--ridrs-radius-sm); box-shadow: var(--ridrs-edge);
  background: rgb(255 255 255 / .06); color: var(--ridrs-text);
  font: 500 13px var(--ridrs-font-text); cursor: pointer; white-space: nowrap; }
.rt-button:disabled { opacity: .45; cursor: default; }
.rt-quiet { color: ${COLORS.muted}; background: rgb(255 255 255 / .035); }
.rt-chevron { width: 14px; height: 14px; opacity: .85; }
.rt-spin { display: inline-block; width: 14px; height: 14px; border-radius: 50%;
  border: 2px solid rgb(255 255 255 / .2); border-top-color: ${COLORS.cyan}; animation: rt-spin 1s linear infinite; }
@keyframes rt-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .rt-spin { animation: none; } }
@container rt-card (max-width: 480px) {
  .rt-panel { grid-template-columns: 40px minmax(0, 1fr); }
  .rt-actions { grid-column: 1 / -1; padding-top: 4px; }
}
`;

export function TrainingStyles() {
  return <style>{CSS}</style>;
}
