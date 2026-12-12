// SPDX-License-Identifier: AGPL-3.0-or-later

/** The garage's studio lighting and instrument panels, inside the fixed frame of ADR 0150. */
export const SETTINGS_CSS = `
.st-settings, .st-licenses {
  height: 100%; min-height: 0; overflow: auto;
  background:
    linear-gradient(115deg, transparent 54%, rgb(150 180 230 / .045) 54% 61%, transparent 61% 66%,
      rgb(150 180 230 / .03) 66% 71%, transparent 71%),
    radial-gradient(70% 60% at 82% 18%, rgb(42 74 120 / .38), transparent 70%),
    linear-gradient(160deg, var(--ridrs-surface), var(--ridrs-bg) 70%); }
.st-settings { --pv-inset-x: var(--ridrs-space-6); display: grid;
  grid-template-columns: 262px minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr);
  color: var(--ridrs-text); font: var(--ridrs-size-body)/1.4 var(--ridrs-font-text); }
.st-head { grid-column: 1 / -1; margin: 28px var(--pv-inset-x) 20px; }
.st-head > .pv-glyph { color: var(--ridrs-accent); }
.st-menu { display: flex; flex-direction: column; gap: 24px; overflow-y: auto;
  padding: 4px 18px 24px 24px; border-right: 1px solid var(--ridrs-line); }
.st-tabs { display: flex; flex-direction: column; gap: 6px; }
.st-tab { display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 10px 14px; border: 0;
  border-radius: var(--ridrs-radius-sm); background: transparent; color: var(--ridrs-text-muted);
  font: 500 15px var(--ridrs-font-text); text-align: left; cursor: pointer; }
.st-tab svg { flex: none; width: 20px; height: 20px; }
.st-tab:hover, .st-options .pv-chip:hover { background: rgb(150 180 230 / .12); color: var(--ridrs-text); }
.st-tab[aria-selected="true"] { background: linear-gradient(100deg, var(--ridrs-card-top), var(--ridrs-surface-raised));
  box-shadow: inset 3px 0 var(--ridrs-accent), var(--ridrs-edge); color: var(--ridrs-text); }
.st-tab[aria-selected="true"] svg { color: var(--ridrs-accent); }
.st-about { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; margin-top: auto;
  padding: 16px 14px 0; border-top: 1px solid var(--ridrs-line); color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small); }
.st-about h2, .st-about p { margin: 0; }
.st-about strong, .st-settings .pv-link:hover { color: var(--ridrs-text); }
.st-panel { container: settings / inline-size; display: flex; flex-direction: column; gap: 14px;
  min-width: 0; overflow: auto; padding: 4px 32px 20px 24px; }
.st-panel > section { flex: none; }
.st-card { padding: 16px 22px; gap: 10px; border-radius: var(--ridrs-radius-lg); box-shadow: var(--ridrs-edge);
  background: linear-gradient(150deg, rgb(27 45 77 / .74), rgb(13 22 38 / .88)); }
.st-card > h2 { display: flex; align-items: center; gap: 10px; letter-spacing: .02em; }
.st-card > h2::before { content: ""; width: 3px; height: 16px; background: var(--ridrs-accent); border-radius: var(--ridrs-radius-pill); }
.st-card .pv-muted, .st-preview { font-size: var(--ridrs-size-small); line-height: 1.45; }
.st-setting, .st-preview { display: flex; gap: 12px; align-items: center; }
.st-setting { justify-content: space-between; font-weight: 500; }
.st-setting + .st-setting, .st-card li + li, .st-preview { padding-top: 8px; border-top: 1px solid var(--ridrs-line); }
.st-setting .pv-muted { margin-top: 4px; max-width: 54ch; font-weight: 400; }
.st-card > [role="status"] strong { color: var(--ridrs-text); font-weight: 500; }
.st-options { display: flex; flex: none; flex-wrap: wrap; max-width: 100%; gap: 3px; padding: 3px;
  border-radius: var(--ridrs-radius); background: var(--ridrs-bg); box-shadow: var(--ridrs-edge); }
.st-options .pv-chip { flex: 1 0 auto; min-width: 76px; background: transparent;
  box-shadow: none; color: var(--ridrs-text-muted); border-radius: var(--ridrs-radius-sm); }
.st-options .pv-chip[aria-pressed="true"] { color: var(--ridrs-accent-text); background: var(--ridrs-accent); }
.st-options .pv-chip:only-child::before { content: ""; width: 8px; height: 8px; border-radius: 50%;
  box-shadow: inset 0 0 0 1px currentColor; }
.st-options .pv-chip:only-child[aria-pressed="true"]::before { background: currentColor; }
.st-preview { color: var(--ridrs-text-muted); }
.st-advanced { margin-right: auto; }
.st-advanced::after { content: ""; width: 7px; height: 7px; border: solid currentColor; border-width: 0 2px 2px 0;
  transform: translateY(-2px) rotate(45deg); }
.st-advanced[aria-expanded="true"]::after { transform: translateY(2px) rotate(225deg); }
.st-bindings { display: grid; grid-template-columns: 1fr minmax(200px, 260px); gap: 6px 16px; align-items: center; }
.st-card li > .pv-muted { flex: 1 1 180px; overflow-wrap: anywhere; }
.st-card li .pv-chip { max-width: 100%; overflow-wrap: anywhere; }
@container settings (max-width: 540px) {
  .st-card { padding: 14px; }
  .st-setting, .st-preview { flex-wrap: wrap; gap: 8px; }
  .st-options:has(:nth-child(2)) { width: 100%; }
  .st-bindings { grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 8px; overflow-wrap: anywhere; }
  .st-bindings .pv-button { flex-wrap: wrap; padding: var(--ridrs-space-2); }
}
/* One scroll area on phones. About follows the active pane, including on short screens. */
[data-breakpoint="compact"] .st-settings { --pv-inset-x: 16px; display: flex; flex-direction: column; }
[data-breakpoint="compact"] .st-head { margin: 16px 16px 8px; }
[data-breakpoint="compact"] .st-head > .pv-glyph { display: none; }
[data-breakpoint="compact"] .st-menu { display: contents; }
[data-breakpoint="compact"] .st-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); flex: none; padding: 6px 16px; }
[data-breakpoint="compact"] .st-tab { padding: 8px; min-height: 44px; gap: 6px; overflow-wrap: anywhere; }
[data-breakpoint="compact"] .st-panel { flex: none; overflow: visible; padding: 12px 16px 20px; }
[data-breakpoint="compact"] .st-about { order: 1; margin: auto 16px 16px; padding: 14px 0; }
`;
