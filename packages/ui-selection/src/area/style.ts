// SPDX-License-Identifier: AGPL-3.0-or-later

export const CSS = `
.se-page { container-type: inline-size; min-width: 0; scroll-margin-top: var(--ridrs-space-4); }
.se-toolbar { display: flex; position: relative; isolation: isolate; align-items: center;
  gap: var(--ridrs-space-3); padding: var(--ridrs-space-4); min-height: 72px;
  background: var(--ridrs-surface); border-radius: var(--ridrs-radius); overflow: hidden; }
.se-panorama { pointer-events: none; position: absolute; z-index: -1; inset: 0 0 0 auto; width: 65%; height: 100%;
  object-fit: cover; object-position: 50% 45%; mask-image: linear-gradient(90deg, transparent, black 68%); }
.se-panorama[data-kind="workout"] { object-position: 50% 35%; }
.se-toolbar .br-search { flex: 0 1 43%; }
.se-toolbar .br-search input { height: 48px; background: var(--ridrs-bg); }
.se-toolbar .pv-button { flex: none; }
.se-toolbar .pv-button[aria-expanded="true"] { color: var(--ridrs-accent); box-shadow: inset 0 0 0 1px currentColor; }
.se-chevron { width: 7px; height: 7px; transform: rotate(45deg); margin: -4px 2px 0;
  border: solid currentColor; border-width: 0 2px 2px 0; }
.se-toolbar [aria-expanded="true"] .se-chevron { transform: rotate(225deg); margin-top: 4px; }
.se-layout, .se-matches, .se-filters, .se-options { display: grid; grid-template-columns: minmax(0, 1fr);
  gap: var(--ridrs-space-4); align-content: start; min-width: 0; }
.se-layout { margin-top: var(--ridrs-space-4); align-items: start; }
.se-matches { gap: var(--ridrs-space-5); }
.se-options { gap: 0; }
.se-summary { display: flex; flex-wrap: wrap; gap: var(--ridrs-space-2); align-items: center;
  justify-content: space-between; min-height: var(--ridrs-control); color: var(--ridrs-text-muted); }
.se-summary strong { color: var(--ridrs-text); }
@container (min-width: 740px) {
  .se-layout[data-expanded="true"] { grid-template-columns: clamp(265px, 28%, 340px) minmax(0, 1fr); gap: var(--ridrs-space-5); }
  .se-options { border-right: 1px solid var(--ridrs-line); padding-right: var(--ridrs-space-4); }
}
@container (max-width: 739px) {
  .se-toolbar { padding: var(--ridrs-space-2); gap: var(--ridrs-space-2); min-height: 56px; }
  .se-toolbar .br-search { flex: 1; }
  .se-toolbar .pv-button { padding-inline: var(--ridrs-space-2); }
  .se-panorama { width: 100%; }
  .se-toolbar .br-search input { padding-left: 34px; padding-right: 36px; }
  .se-toolbar .br-search input:placeholder-shown { padding-right: var(--ridrs-space-1); }
  .se-toolbar .br-search > .br-icon { left: 9px; }
  .se-toolbar .br-search .pv-icon { right: 2px; }
}
.se-reading, .se-pick, .se-switch { display: flex; justify-content: space-between;
  gap: var(--ridrs-space-2); align-items: center; }
.se-filters { gap: 0; container-type: inline-size; }
.se-filters fieldset { margin: 0; min-width: 0; border: 0; padding: 0; }
.se-filters .se-range { padding: var(--ridrs-space-2) 0; border-top: 1px solid var(--ridrs-line); }
.se-reading { flex-wrap: wrap; }
.se-reading strong { font: italic 700 var(--ridrs-size-body) var(--ridrs-font-display); text-transform: uppercase; }
.se-reading span { font: 600 var(--ridrs-size-body) var(--ridrs-font-mono); color: var(--ridrs-text-muted); }
.se-range[data-active="true"] .se-reading span { color: var(--ridrs-text); }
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
.se-group { display: grid; grid-template-columns: minmax(0, 1fr); }
.se-filters .se-group, .se-switch { border-top: 1px solid var(--ridrs-line); }
.se-pick, .se-choice, .se-switch { background: none; color: var(--ridrs-text-muted); border: none; padding: 0;
  min-height: var(--ridrs-control); font: 500 var(--ridrs-size-small) var(--ridrs-font-text); cursor: pointer; }
.se-pick strong { display: flex; align-items: center; justify-content: space-between; gap: var(--ridrs-space-2);
  width: 60%; text-align: left; min-height: var(--ridrs-control-sm); padding-inline: var(--ridrs-space-3);
  box-sizing: border-box; border-radius: var(--ridrs-radius-sm); background: var(--ridrs-surface); box-shadow: var(--ridrs-edge);
  font-weight: 500; overflow-wrap: anywhere; }
.se-pick strong[data-active="true"] { color: var(--ridrs-text); }
.se-pick strong::after { content: ""; flex: none; width: 6px; height: 6px; transform: rotate(45deg); margin-bottom: 3px;
  border: solid currentColor; border-width: 0 2px 2px 0; }
.se-pick[aria-expanded="true"] strong::after { transform: rotate(225deg); margin-top: 6px; }
.se-choice { text-align: left; padding-left: var(--ridrs-space-3); background: var(--ridrs-surface); }
.se-choice[aria-pressed="true"] { color: var(--ridrs-accent); }
.se-choice:hover, .se-pick:hover strong { background: var(--ridrs-surface-raised); }
.se-switch::after { content: ""; width: 38px; height: 22px; flex: none; border-radius: var(--ridrs-radius-pill);
  background: radial-gradient(circle at 11px center, var(--ridrs-text) 8px, transparent 9px), var(--ridrs-card-glow); }
.se-switch[aria-pressed="true"]::after { background: radial-gradient(circle at 27px center, var(--ridrs-bg) 8px, transparent 9px), var(--ridrs-accent); }
`;
