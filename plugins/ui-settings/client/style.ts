// SPDX-License-Identifier: AGPL-3.0-or-later

/** The garage's studio lighting and instrument panels, inside the fixed frame of ADR 0150. */
export const SETTINGS_CSS = `
.st-settings, .st-licenses, .st-hud-page {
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
.st-tab { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 10px 6px;
  border: 0; border-bottom: 1px solid var(--ridrs-line); border-radius: 0; background: transparent;
  color: var(--ridrs-text-muted); font: 500 var(--ridrs-size-body) var(--ridrs-font-text);
  text-align: left; cursor: pointer; }
.st-tab svg { flex: none; width: 20px; height: 20px; }
.st-tab:hover, .st-options .pv-chip:hover { background: rgb(150 180 230 / .12); color: var(--ridrs-text); }
.st-tab[aria-selected="true"] { color: var(--ridrs-accent); }
.st-tab::after { content: ""; flex: none; width: 6px; height: 6px;
  border-radius: 50%; margin-left: auto; }
.st-tab[aria-selected="true"]::after { background: currentColor; }
.st-about { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; margin-top: auto;
  padding: 16px 6px 0; border-top: 1px solid var(--ridrs-line); color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small); }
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
/* Keep the same alignment across two-way choices, regardless of label length. */
.st-options:has(> :nth-child(2):last-child) { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
  width: min(272px, 100%); }
.st-options .pv-chip { overflow-wrap: anywhere; }
.st-preview .pv-label { border-color: currentColor; }
.pv-dialog-backdrop:has([data-dialog-hud]) {
  background: radial-gradient(ellipse at 50% 26%, rgb(42 74 120 / .66), rgb(7 9 14 / .9) 90%);
  backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); }
.st-hud-page { container: cockpit / size; box-sizing: border-box;
  padding: var(--hud-top, 0px) var(--hud-side, 0px) var(--hud-bottom, 0px); }
.pv-dialog-frame:has([data-dialog-hud]) > .pv-dialog-close {
  top: calc(var(--hud-top, 0px) + 16px); right: calc(var(--hud-side, 0px) + 16px); }
.st-hud-preview { position: absolute; inset: 0; z-index: 2; overflow: hidden; pointer-events: none;
  color: var(--ridrs-text); font: var(--ridrs-size-body)/1.4 var(--ridrs-font-text); }
.st-hud-preview * { pointer-events: none !important; }
.st-hud-preview [data-hud-part] { pointer-events: auto !important; cursor: pointer; outline-offset: 3px; }
.st-hud-preview [data-hud-part]:hover { outline: 1px solid var(--ridrs-text); }
.st-hud-preview[data-active="intervals"] [data-hud-part="intervals"],
.st-hud-preview[data-active="fields"] [data-hud-part="fields"],
.st-hud-preview[data-active="route"] [data-hud-part="route"],
.st-hud-preview[data-active="power"] [data-hud-part="power"],
.st-hud-preview[data-active="heartRate"] [data-hud-part="heartRate"],
.st-hud-preview[data-active="cadence"] [data-hud-part="cadence"] { outline: 2px solid var(--ridrs-accent); }
.st-hud { container: hud / inline-size; display: grid; grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto; height: 100%; color: var(--ridrs-text);
  font: 500 var(--ridrs-size-body)/1.4 var(--ridrs-font-text); }
.st-hud, .st-hud * { box-sizing: border-box; }
.st-hud:focus { outline: none; }
.st-hud :focus-visible { outline: var(--ridrs-focus-ring); outline-offset: 2px; }
.st-hud-body { display: flex; flex-direction: column; gap: 10px; overflow: auto; padding: 6px 18px 12px; }
.st-hud-body > * { flex: none; }
.st-hud-head, .st-hud-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.st-hud-head { min-height: 72px; padding: 0 60px 0 18px; gap: 14px; }
.st-hud-head h1 { margin: 0; font-size: var(--ridrs-size-value); }
.st-hud-head .pv-back-pill { min-height: var(--ridrs-control-sm); color: var(--ridrs-text-muted); }
.st-hud-tools { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.st-hud-edit { display: flex; align-items: center; gap: 8px; padding: 8px 10px;
  min-height: var(--ridrs-control); border: 0; border-radius: var(--ridrs-radius-sm);
  box-shadow: var(--ridrs-edge); color: var(--ridrs-text); background: rgb(7 9 14 / .48);
  font: 500 var(--ridrs-size-small)/1.25 var(--ridrs-font-text); text-align: left;
  cursor: pointer; overflow-wrap: anywhere; }
.st-hud-edit svg { flex: none; color: var(--ridrs-text-muted); }
.st-hud-edit:hover, .st-hud .pv-back-pill:hover, .st-hud-actions .pv-chip:hover { background: var(--ridrs-card-top); }
.st-hud-edit[aria-expanded=true] { color: var(--ridrs-accent); background: rgb(204 255 0 / .08);
  box-shadow: inset 0 0 0 1px currentColor; }
.st-hud-edit:is(:hover, [aria-expanded=true]) svg { color: currentColor; }
.st-hud .pv-muted { font-size: var(--ridrs-size-small); font-weight: 400; }
.st-hud-actions { justify-content: space-between; }
.st-hud > footer { padding: 10px 18px 12px;
  border-top: 1px solid var(--ridrs-line); }
.st-hud-actions .pv-chip { flex: auto; }
.st-hud-actions .pv-link:hover { color: var(--ridrs-text); }
.st-hud-actions .pv-primary { min-width: 100px; }
.st-hud-options { display: grid; gap: 8px; grid-template-columns: minmax(0, 1fr);
  padding-top: 10px; border-top: 1px solid var(--ridrs-line); }
.st-hud[data-editing] .st-hud-head h1 { font-size: var(--ridrs-size-title); }
.st-hud-head h1 span { color: var(--ridrs-text-muted); }
.st-hud-options .pv-chip { min-height: var(--ridrs-control-sm); font-size: var(--ridrs-size-small); padding: 6px 10px; }
.st-hud-options .st-setting { font-size: var(--ridrs-size-small); overflow-wrap: anywhere; }
.st-hud-options .st-setting + .st-setting { border: 0; padding: 0; }
.st-hud-options .st-setting .st-options { padding: 0; }
.st-hud-options .st-setting .pv-chip { min-width: 68px; }
.st-hud-grid, .st-hud-range { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.st-hud-grid { grid-template-columns: repeat(auto-fit, minmax(min(140px, 100%), 1fr)); }
.st-hud-options label { display: grid; gap: 4px; min-width: 0; color: var(--ridrs-text-muted);
  font-size: var(--ridrs-size-small); }
.st-hud-range label { grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 8px; }
.st-hud-options :is(select, input) { min-width: 0; width: 100%; box-sizing: border-box; padding: 6px 10px;
  min-height: 36px; border: 1px solid var(--ridrs-line); border-radius: var(--ridrs-radius-sm);
  color: var(--ridrs-text); background: var(--ridrs-bg); font: inherit; font-variant-numeric: tabular-nums; }
.st-hud-options input::placeholder { color: var(--ridrs-text-muted); }
.st-hud-range [role=alert] { grid-column: 1 / -1; color: var(--ridrs-warn); }
.st-hud-range [aria-invalid=true] { border-color: var(--ridrs-warn); }
@container cockpit (min-width: 660px) and (min-height: 480px) {
  .st-hud-head { padding-left: 32px; }
  .st-hud-body { gap: 20px; padding: 8px 32px 20px; }
  .st-hud-tools { gap: 12px; }
  .st-hud-edit { min-height: var(--ridrs-control-lg); gap: 12px; padding-inline: 16px; }
  .st-hud-edit, .st-hud-options .st-setting, .st-hud-options label { font-size: var(--ridrs-size-body); }
  .st-hud-options { gap: 12px; padding-top: 20px; }
  .st-hud > footer { padding: 16px 32px; }
  .st-hud-head .pv-back-pill, .st-hud-options .pv-chip { min-height: var(--ridrs-control); }
}
@container hud (max-width: 472px) {
  .st-hud-edit { flex-direction: column; justify-content: center; gap: 4px; text-align: center; padding: 6px 2px; }
  .st-hud-range label { grid-template-columns: minmax(0, 1fr); gap: 4px; }
}
@container cockpit (max-height: 465px) {
  .st-hud[data-editing] .st-hud-tools { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .st-hud[data-editing] .st-hud-edit { min-height: var(--ridrs-control-sm); padding: 6px; justify-content: center; }
  .st-hud[data-editing] .st-hud-edit span { display: none; }
  .st-hud-options { gap: 6px; padding-top: 8px; }
}
@container hud (max-width: 416px) {
  .st-hud-head { gap: 8px; }
  .st-hud[data-editing] .pv-back-pill { font-size: 0; padding: 0; width: var(--ridrs-control-sm); gap: 0; }
}
@container cockpit (max-height: 280px) {
  .st-hud-head { min-height: 56px; }
  .st-hud > footer { padding-block: 6px; }
}
.st-card .st-location, .st-plugins .st-pending { padding: 12px 14px; background: var(--ridrs-surface);
  border-radius: var(--ridrs-radius-sm); }
.st-location [data-media-place-path] { color: var(--ridrs-text-muted); font: var(--ridrs-size-small)/1.5 var(--ridrs-font-mono); }
.st-card > [role="status"]:empty { display: none; }
.st-plugins .st-pending { justify-content: space-between; color: var(--ridrs-warn); }
.st-plugins li .pv-chip { flex: 0 1 248px; justify-content: flex-start; text-align: left;
  border-radius: var(--ridrs-radius-sm); background: var(--ridrs-surface); color: var(--ridrs-text-muted); }
.st-plugins li .pv-chip::before { content: ""; flex: none; width: 10px; height: 10px;
  border-radius: 50%; box-shadow: inset 0 0 0 1px currentColor; }
.st-plugins li .pv-chip[aria-pressed="true"] { color: var(--ridrs-text); box-shadow: var(--ridrs-edge); }
.st-plugins li .pv-chip[aria-pressed="true"]::before { background: var(--ridrs-accent); box-shadow: none; }
.st-plugins li .pv-chip:disabled { opacity: .75; }
.st-plugins li .pv-chip:enabled:hover, .st-bindings .pv-button:hover, .st-licenses .lic-entry:hover {
  background: var(--ridrs-card-top); }
.st-bindings [role="columnheader"] { font: 500 var(--ridrs-size-label) var(--ridrs-font-mono);
  text-transform: uppercase; letter-spacing: .12em; padding-block: 6px; }
.st-bindings .pv-button { padding-block: var(--ridrs-space-1); background: var(--ridrs-surface); }
.st-bindings .pv-button[aria-pressed="true"] { box-shadow: inset 0 0 0 1px var(--ridrs-accent);
  background: rgb(204 255 0 / .06); min-height: var(--ridrs-control); }
.st-bindings .pv-button[aria-pressed="true"] > :first-child { color: var(--ridrs-accent); }
.st-licenses .pv-section { padding: 16px; border-radius: var(--ridrs-radius-lg);
  background: var(--ridrs-card-quiet); box-shadow: var(--ridrs-edge); min-width: 0; }
.st-licenses .lic-block { max-width: 86ch; padding: 12px; line-height: 1.6;
  background: var(--ridrs-surface); border-radius: var(--ridrs-radius-sm); }
.st-licenses .lic-entry { background: var(--ridrs-surface); overflow-wrap: anywhere; }
.st-licenses .lic-meta { color: var(--ridrs-text-muted); opacity: 1; font-family: var(--ridrs-font-mono); }
.st-licenses [data-credits] { overflow-wrap: anywhere; }
.st-licenses [data-license-text] { margin-top: 12px; }
@container settings (max-width: 540px) {
  .st-card { padding: 14px; }
  .st-setting, .st-preview { flex-wrap: wrap; gap: 8px; }
  .st-options:has(> :nth-child(2):last-child), .st-plugins li .pv-chip { width: 100%; flex-basis: 100%; }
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
