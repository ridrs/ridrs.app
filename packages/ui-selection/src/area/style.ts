// SPDX-License-Identifier: AGPL-3.0-or-later

export const CSS = `
.se-page { container-type: inline-size; min-width: 0; scroll-margin-top: var(--ridrs-space-4); }
/* Reserve the visible page while filtering, even when the last card disappears. */
.se-page[data-searching="true"] { min-height: calc(100dvh - 100px); }

.se-search { --inset: var(--ridrs-space-4); background: var(--ridrs-surface);
  border-radius: var(--ridrs-radius-lg); box-shadow: var(--ridrs-edge); }
.se-toolbar { display: flex; align-items: center; padding: var(--ridrs-space-2);
  gap: var(--ridrs-space-3); }
.se-toolbar .br-search { flex: 1; }
.se-toolbar .br-search input { height: 44px; background: transparent; border-color: transparent; }
.se-toolbar .br-search input:focus { background: var(--ridrs-bg); border-color: var(--ridrs-focus); }
.se-toolbar .pv-button { flex: none; min-height: 44px; }
.se-toolbar .pv-button[aria-expanded="true"] { color: var(--ridrs-accent);
  background: color-mix(in srgb, var(--ridrs-accent) 10%, var(--ridrs-surface)); }
.se-count-results { color: var(--ridrs-text-muted); margin-inline: var(--ridrs-space-2);
  font: 500 var(--ridrs-size-small) var(--ridrs-font-mono); }
.se-page[data-searching="true"] .se-count-results { color: var(--ridrs-info); }
.se-count { background: var(--ridrs-accent); color: var(--ridrs-accent-text); padding: 2px 6px;
  font: 700 var(--ridrs-size-label) var(--ridrs-font-mono); border-radius: var(--ridrs-radius-pill); }
.se-chevron, .se-pick::after { content: ""; flex: none; width: 7px; height: 7px;
  transform: rotate(45deg); margin: -4px 2px 0 4px; border: solid currentColor; border-width: 0 2px 2px 0; }
.se-toolbar [aria-expanded="true"] .se-chevron, .se-pick[aria-expanded="true"]::after {
  transform: rotate(225deg); margin-top: 4px; }
.se-matches { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--ridrs-space-5);
  margin-top: var(--ridrs-space-4); }
.se-summary, .se-actions, .se-switches, .se-budgets, .se-empty { display: flex; align-items: center;
  flex-wrap: wrap; gap: var(--ridrs-space-2); }
.se-summary { padding: 0 var(--inset) var(--ridrs-space-3); }
.se-summary .pv-chip { max-width: 100%; overflow-wrap: anywhere; text-align: left; }
.se-summary .br-icon { width: 16px; height: 16px; color: var(--ridrs-text-muted); }
.se-summary .pv-link, .se-empty .pv-button { margin-left: auto; }
.se-empty { margin: 0; background: var(--ridrs-surface); border-radius: var(--ridrs-radius);
  padding: var(--ridrs-space-4); color: var(--ridrs-text-muted); }
.se-empty span { flex: 1 1 16ch; }
.se-options { margin-inline: var(--inset); border-top: 1px solid var(--ridrs-line); }
.se-filters { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--ridrs-space-5); padding: var(--ridrs-space-4) 0; }
.se-filters[data-kind="workout"] { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.se-column { display: flex; flex-direction: column; min-width: 0; gap: var(--ridrs-space-3); }
.se-column .pv-muted, .se-footer .pv-muted { font-size: var(--ridrs-size-small); }
.se-column .pv-muted { margin-block: auto; }
.se-filters fieldset { margin: 0; min-width: 0; border: 0; padding: 0; }
.se-range { container-type: inline-size; }
.se-reading { display: flex; justify-content: space-between; align-items: center;
  flex-wrap: wrap; gap: var(--ridrs-space-2); margin-bottom: var(--ridrs-space-1); }
.se-reading strong { font: italic 700 var(--ridrs-size-body) var(--ridrs-font-display); text-transform: uppercase; }
.se-reading span { font: 500 var(--ridrs-size-small) var(--ridrs-font-mono); color: var(--ridrs-text-muted); }
.se-range[data-active="true"] .se-reading span { color: var(--ridrs-accent); }
.se-budgets { gap: var(--ridrs-space-1); }
.se-budgets .pv-chip { flex: 1 0 auto; padding-inline: var(--ridrs-space-1);
  min-height: var(--ridrs-control); font-size: var(--ridrs-size-small); }
.se-switches { gap: var(--ridrs-space-2) var(--ridrs-space-5); margin-bottom: var(--ridrs-space-3); }
.se-footer { display: flex; align-items: center; gap: var(--ridrs-space-3); border-top: 1px solid var(--ridrs-line); }
.se-footer .pv-muted { flex: 1; }
.se-actions { justify-content: flex-end; gap: var(--ridrs-space-4); margin-left: auto;
  padding-block: var(--ridrs-space-3); }
.se-show { font-size: var(--ridrs-size-small); }
.se-track { position: relative; margin-inline: var(--ridrs-space-3); height: var(--ridrs-control);
  touch-action: none; cursor: pointer; user-select: none; }
.se-track::after { content: ""; position: absolute; inset: 0 -12px; }
.se-track::before, .se-fill { content: ""; position: absolute; top: 12px; height: 4px; background: var(--ridrs-card-glow);
  border-radius: var(--ridrs-radius-pill); left: 0; right: 0; }
.se-fill { background: var(--ridrs-text-muted); }
.se-range[data-active="true"] .se-fill { background: var(--ridrs-accent); }
.se-track input { position: absolute; width: 16px; height: 16px; top: 6px; margin: 0; padding: 0;
  transform: translateX(-50%); appearance: none; pointer-events: none; background: var(--ridrs-text);
  border-radius: 50%; border: 1px solid var(--ridrs-surface); box-shadow: var(--ridrs-shadow); }
.se-track input::-webkit-slider-thumb { appearance: none; }
.se-track input::-moz-range-thumb { opacity: 0; }
.se-track input:focus-visible { outline: var(--ridrs-focus-ring); outline-offset: 2px; }
.se-ticks { position: absolute; inset: 25px 0 0; color: var(--ridrs-text-muted);
  font: 500 var(--ridrs-size-label) var(--ridrs-font-mono); }
.se-ticks span { position: absolute; transform: translateX(-50%); }
.se-ticks span::before { content: ""; position: absolute; bottom: 100%; left: 50%; width: 1px; height: 3px; background: currentColor; }
@container (max-width: 240px) { .se-ticks span:nth-child(even) { display: none; } }

.se-group { position: relative; }
.se-pick, .se-choice, .se-switch { display: flex; align-items: center; gap: var(--ridrs-space-2);
  width: 100%; min-height: var(--ridrs-control); font: 500 var(--ridrs-size-small) var(--ridrs-font-text);
  color: var(--ridrs-text-muted); background: none; border: 0; cursor: pointer; text-align: left;
  border-radius: var(--ridrs-radius-sm); padding: 0 var(--ridrs-space-3); }
.se-pick { box-shadow: var(--ridrs-edge); background: var(--ridrs-surface-raised); }
.se-pick strong { margin-left: auto; text-align: right; font-weight: 500; color: var(--ridrs-text); overflow-wrap: anywhere; }
.se-pick strong[data-active="true"], .se-choice[aria-pressed="true"] { color: var(--ridrs-accent); }
.se-choices { scroll-margin-block-end: var(--ridrs-space-3); position: absolute; z-index: 3; left: 0; right: 0; top: calc(100% + var(--ridrs-space-1));
  border-radius: var(--ridrs-radius); background: var(--ridrs-surface-raised); padding: var(--ridrs-space-2);
  box-shadow: var(--ridrs-edge), var(--ridrs-shadow); max-height: min(42vh, 300px); overflow-y: auto; }
.se-choice { color: var(--ridrs-text); justify-content: space-between; overflow-wrap: anywhere; }
.se-choice[aria-pressed="true"] { background: var(--ridrs-surface); }
.se-switch { width: auto; padding: 0; min-height: var(--ridrs-control-sm); color: var(--ridrs-text); }
.se-switch::before { content: ""; width: 32px; height: 18px; flex: none; border-radius: var(--ridrs-radius-pill);
  background: radial-gradient(circle at 9px center, var(--ridrs-text-muted) 6px, transparent 7px), var(--ridrs-card-glow); }
.se-switch[aria-pressed="true"]::before { background: radial-gradient(circle at 23px center, var(--ridrs-bg) 6px, transparent 7px), var(--ridrs-accent); }
@media (hover: hover) {
  .se-choice:hover, .se-pick:hover { box-shadow: inset 0 0 0 1px var(--ridrs-text-muted); }
}
@media (prefers-reduced-motion: no-preference) {
  .se-chevron, .se-pick::after { transition: transform var(--ridrs-ease); }
  .se-choices { animation: se-reveal var(--ridrs-ease); }
  .se-options { display: grid; animation: se-open 180ms ease-out; }
  .se-body { min-width: 0; min-height: 0; }
  @keyframes se-open {
    from { grid-template-rows: 0fr; opacity: 0; overflow: clip; }
    to { grid-template-rows: 1fr; opacity: 1; overflow: clip; }
  }
  @keyframes se-reveal { from { opacity: 0; transform: translateY(-6px); } }
}
@container (max-width: 1020px) {
  .se-filters[data-kind="route"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container (max-width: 780px) {
  .se-filters[data-kind="workout"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .se-categories { grid-column: 1 / -1; flex-direction: row; flex-wrap: wrap; }
  .se-categories .se-group { flex: 1 1 210px; }
}
@container (max-width: 540px) {
  .se-search { --inset: var(--ridrs-space-3); }
  .se-toolbar { gap: var(--ridrs-space-1); flex-wrap: wrap; }
  .se-toolbar .pv-button { padding-inline: var(--ridrs-space-3); }
  .se-filter-text, .se-chevron { display: none; }
  .se-count-results { order: 1; flex: 1 0 90%; margin: 0 0 var(--ridrs-space-1) var(--ridrs-space-2); }
  .se-page[data-searching="false"] .se-count-results { display: none; }
  .se-toolbar .br-search input { padding-left: 34px; padding-right: 36px; }
  .se-toolbar .br-search input:placeholder-shown { padding-right: var(--ridrs-space-1); }
  .se-toolbar .br-search > .br-icon { left: 9px; }
  .se-toolbar .br-search .pv-icon { right: 2px; }
  .se-filters[data-kind] { grid-template-columns: minmax(0, 1fr); gap: var(--ridrs-space-3); padding-block: var(--ridrs-space-3); }
  .se-column { gap: var(--ridrs-space-1); }
  .se-column.se-categories { gap: var(--ridrs-space-2); }
  .se-reading { margin: 0; }
  .se-pick, .se-budgets .pv-chip { min-height: 36px; }
  .se-switches { display: grid; grid-template-columns: 1.35fr 1fr; gap: var(--ridrs-space-1) var(--ridrs-space-2); }
  .se-switch { gap: var(--ridrs-space-1); }
  .se-footer { display: contents; }
  .se-footer .pv-muted { padding-bottom: var(--ridrs-space-2); }
  .se-actions { justify-content: space-between; gap: var(--ridrs-space-2); padding-block: var(--ridrs-space-2);
    background: var(--ridrs-surface); border-top: 1px solid var(--ridrs-line); }
  @media (min-height: 500px) {
    .se-actions { position: sticky; bottom: 0; z-index: 1; }
    .se-options :is(button, input, .se-choices) { scroll-margin-block-end: 64px; }
  }
}
@container (max-width: 350px) {
  .se-toolbar .br-search input::placeholder { font-size: var(--ridrs-size-small); }
  .se-toolbar .pv-button, .se-show { padding-inline: var(--ridrs-space-2); }
  .se-actions { gap: var(--ridrs-space-1); }
  .se-actions .pv-button { font-size: 12px; }
}
`;
