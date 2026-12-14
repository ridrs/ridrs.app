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
.st-hud { display: grid; gap: 8px; }
.st-hud-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.st-hud-actions > p { margin: 0 auto 0 0; color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small); }
.st-hud-stage { position: relative; padding: 44px 0; border-radius: var(--ridrs-radius-lg);
  background: var(--ridrs-card-quiet); box-shadow: var(--ridrs-edge); }
.st-hud-frame { position: relative; overflow: hidden; aspect-ratio: 16 / 9;
  background: radial-gradient(ellipse at 50% 42%, rgb(91 143 188 / .32), transparent 78%),
    linear-gradient(168deg, var(--ridrs-card-top), var(--ridrs-card-glow) 47%, var(--ridrs-surface-raised) 47.2%, var(--ridrs-card-bottom) 85%); }
.st-hud-preview { position: absolute; width: 1440px; height: 810px; transform-origin: top left;
  --ridrs-hud-inset-top: 16px; --ridrs-hud-inset-bottom: 16px; --hud-dial-width: 202px; }
.st-hud-tools { position: absolute; inset: 44px 0; pointer-events: none; }
.st-hud-edit { position: absolute; border: 0; padding: 0; background: transparent; color: var(--ridrs-text-muted);
  font: 500 var(--ridrs-size-small)/1.2 var(--ridrs-font-text); cursor: pointer; pointer-events: auto; }
.st-hud-edit span { position: absolute; display: flex; justify-content: center; align-items: center; gap: 6px;
  height: 44px; left: 0; right: 0; bottom: 100%; overflow-wrap: anywhere; }
.st-hud-edit svg { flex: none; }
.st-hud-edit:hover, .st-hud-edit:focus-visible { color: var(--ridrs-text); background: rgb(255 255 255 / .055); }
.st-hud-edit[aria-expanded=true] { color: var(--ridrs-accent); }
.st-hud-edit[aria-expanded=true] span { box-shadow: inset 0 -2px currentColor; }
.st-hud-intervals { top: 0; left: 0; width: 23%; height: 52%; }
.st-hud-fields { top: 0; left: 27%; width: 46%; height: 20%; }
.st-hud-route { top: 0; right: 0; width: 26%; height: 38%; }
.st-hud-power, .st-hud-heartRate, .st-hud-cadence { bottom: 0; height: 28%; width: 15%; }
.st-hud-power { left: 27.5%; }
.st-hud-heartRate { left: 42.5%; }
.st-hud-cadence { left: 57.5%; }
.st-hud-edit:nth-child(n+4) span { top: 100%; bottom: auto; }
.st-hud-edit:nth-child(n+4)[aria-expanded=true] span { box-shadow: inset 0 2px currentColor; }
.st-hud-options { position: absolute; top: 45%; left: 50%; transform: translate(-50%, -50%);
  box-sizing: border-box; width: min(46%, 510px); background: var(--ridrs-surface-raised);
  box-shadow: var(--ridrs-edge), var(--ridrs-shadow); padding: 8px 12px; gap: 5px;
  --ridrs-control: var(--ridrs-control-sm); }
.st-hud-options .pv-chip { font-size: var(--ridrs-size-small); padding: 5px 10px; }
.st-hud-options .st-setting + .st-setting { border: 0; padding: 0; }
.st-hud-options .st-setting .st-options { padding: 0; }
.st-hud-options .st-setting .pv-chip { min-width: 62px; }
.st-hud-options .st-hud-range label { grid-template-columns: auto minmax(0, 1fr); align-items: center; }
.st-hud-options .st-hud-actions { gap: 4px; }
.st-hud-options .st-hud-actions .pv-chip { flex: auto; }
.st-hud-options > h2 button { margin-left: auto; }
.st-hud-options .st-setting { font-size: var(--ridrs-size-small); overflow-wrap: anywhere; }
.st-hud-options .pv-muted { margin: 0; }
.st-hud-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(99px, 1fr)); gap: 4px; }
.st-hud-options label { display: grid; gap: 4px; min-width: 0; color: var(--ridrs-text-muted);
  font-size: var(--ridrs-size-small); }
.st-hud-options :is(select, input) { min-width: 0; width: 100%; box-sizing: border-box; padding: 5px;
  min-height: var(--ridrs-control); border: 1px solid var(--ridrs-line); border-radius: var(--ridrs-radius-sm);
  color: var(--ridrs-text); background: var(--ridrs-bg); font: inherit; font-variant-numeric: tabular-nums; }
.st-hud-options input::placeholder { color: var(--ridrs-text-muted); }
.st-hud-range { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.st-hud-range > p { grid-column: 1 / -1; overflow-wrap: anywhere; }
.st-hud-range [role=alert] { color: var(--ridrs-warn); }
.st-hud-range [aria-invalid=true] { border-color: var(--ridrs-warn); }
@container settings (max-width: 750px) {
  .st-hud-options { position: relative; inset: auto; transform: none; width: 100%; margin-top: 44px; gap: 10px; --ridrs-control: inherit; }
  .st-hud-stage:has(.st-hud-options) { padding-bottom: 0; }
  .st-hud-tools { bottom: auto; aspect-ratio: 16 / 9; }
}
@container settings (max-width: 720px) {
  .st-hud-edit span { width: 33.33cqw; }
  .st-hud-fields span, .st-hud-heartRate span { left: 50%; transform: translateX(-50%); }
  .st-hud-power span { left: -27.5cqw; }
  .st-hud-route span { left: auto; }
  .st-hud-cadence span { left: 9.17cqw; }
  .st-hud-edit svg { display: none; }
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
