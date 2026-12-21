// SPDX-License-Identifier: AGPL-3.0-or-later

/** While the pointer is in use and seen: at other times nothing is hovered, wherever it rests. */
const POINTER = ':root[data-input-mode="pointer"]:not([data-cursor-hidden])';

export const SEARCH_FIELD_CSS = `
.br-icon { flex: none; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8;
  stroke-linecap: round; stroke-linejoin: round; }

.br-search { position: relative; min-width: 0; }
.br-search > .br-icon { position: absolute; left: 14px; top: 50%; translate: 0 -50%;
  color: var(--ridrs-text-muted); pointer-events: none; }
.br-search .pv-icon { position: absolute; right: 6px; top: 50%; translate: 0 -50%; width: var(--ridrs-control-sm); }
.br-search input { box-sizing: border-box; width: 100%; height: 44px; padding: 0 46px; border: 1px solid var(--ridrs-line);
  border-radius: var(--ridrs-radius); background: var(--ridrs-bg); color: inherit; font: inherit;
  font-size: var(--ridrs-size-body); appearance: none; -webkit-appearance: none; }
.br-search input::-webkit-search-cancel-button { display: none; }
.br-search input::placeholder { color: var(--ridrs-text-muted); }
.br-search input:focus { border-color: var(--ridrs-focus); }
`;

/**
 * The look of a selection, in the briefing's design (ADR 0130) and on the main screen's tokens. The
 * page sets `--br-x`, the inset of the head, the list and the footer. A chosen row is marked by a
 * filled edge and a check, never by a ring: the ring is the focus alone (AGENTS.md rule 12).
 */
export const SELECTION_CSS = `
${SEARCH_FIELD_CSS}
.br-hint { margin: 0; color: var(--ridrs-text-muted); font-size: 14px; }

:root[data-input-mode="keyboard"] .br-item:focus { outline: var(--ridrs-focus-ring); outline-offset: 2px; }

/* Keep the query and filter groups visible as the results scroll. */
.br-select { display: flex; flex-direction: column; min-height: 0; min-width: 0; padding: 4px var(--br-x); }
.br-select-head { flex: none; display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 36%);
  align-items: center; gap: 12px 24px; padding: 14px 18px; border: 1px solid var(--ridrs-line);
  border-radius: var(--ridrs-radius-lg) var(--ridrs-radius-lg) 0 0; background: var(--ridrs-card-quiet); }
.br-heading { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.br-select-title { margin: 0; font-size: 22px; line-height: 1.1; }
.br-count { font: 500 var(--ridrs-size-small) var(--ridrs-font-mono); color: var(--ridrs-info); }
.br-select-head .br-hint { margin-top: 4px; }
.br-select-head .br-hint[data-warn] { color: var(--ridrs-warn); }
.br-filters { grid-column: 1 / -1; display: flex; gap: 6px; flex-wrap: wrap; max-height: 80px;
  overflow: auto; margin: -5px; padding: 5px; }
.br-filters .pv-chip { min-height: var(--ridrs-control-sm); padding: 6px 12px;
  font-size: var(--ridrs-size-small); overflow-wrap: anywhere; scroll-margin: 6px; }
.br-list { flex: 1; min-height: 0; overflow: hidden auto; scrollbar-gutter: stable; overscroll-behavior: contain;
  padding: 8px; border: 1px solid rgb(148 170 205 / .2); border-top: 0;
  border-radius: 0 0 var(--ridrs-radius-lg) var(--ridrs-radius-lg); background: rgb(7 11 20 / .72); }
.br-list ul { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; margin: 0; padding: 0; list-style: none; }
.br-item { display: grid; grid-template-columns: 84px minmax(0, 1fr) 23% 26px; align-items: center;
  gap: 18px; width: 100%; min-height: 72px; padding: 8px 16px 8px 8px; border: 1px solid rgb(148 170 205 / .16);
  border-radius: var(--ridrs-radius); background: var(--ridrs-card-quiet); color: inherit; font: inherit; text-align: left;
  cursor: pointer; scroll-margin: 8px; content-visibility: auto; contain-intrinsic-height: 72px;
  transition: background var(--ridrs-ease), border-color var(--ridrs-ease); }
${POINTER} .br-item:hover:not(:disabled) { border-color: rgb(148 170 205 / .5); background: #1a2945; }
/* Selected is volt with a check; cyan is the focus alone, and hover only brightens. */
.br-item[aria-pressed="true"] { border-color: var(--ridrs-accent);
  background: linear-gradient(90deg, rgb(204 255 0 / .13), rgb(204 255 0 / .03) 60%), #101a2e; }
${POINTER} .br-item[aria-pressed="true"]:hover { border-color: var(--ridrs-accent); background: linear-gradient(90deg, rgb(204 255 0 / .17), rgb(204 255 0 / .05) 60%), #1a2945; }
/* What cannot be taken here, such as a route not on this device during a ride. */
.br-item:disabled { opacity: .48; cursor: default; }
.br-item-picture { position: relative; display: grid; place-items: center; width: 84px; height: 54px; overflow: hidden;
  border-radius: var(--ridrs-radius-sm); background: #17233a; color: var(--ridrs-info); }
.br-item-picture img { width: 100%; height: 100%; object-fit: cover; }
.br-item-ai { position: absolute; right: 3px; bottom: 3px; padding: 1px 4px; border-radius: 4px;
  background: rgb(8 12 20 / .8); color: #f2f5fa; font: 600 11px/1.2 var(--ridrs-font-text); }
.br-item-picture .br-icon { width: 28px; height: 28px; stroke-width: 1.4; }
.br-item-text { display: grid; gap: 3px; min-width: 0; }
.br-item-caption { overflow-wrap: anywhere; font-size: 17px; line-height: 1.3; font-weight: 600; }
.br-item-preview { pointer-events: none; }
[data-picker="workout"] .br-item { grid-template-columns: 19% minmax(0, 1fr) auto 26px; }
[data-picker="workout"] .br-item-picture, [data-picker="workout"] .br-item-preview { grid-column: 1; grid-row: 1; }
[data-picker="workout"] .br-item-picture { width: 100%; background: var(--ridrs-bg); color: var(--ridrs-accent); }
[data-picker="workout"] .br-item-preview { position: relative; margin: 0 8px; height: 38px; }
[data-picker="workout"] .br-item-preview .br-chart { --wc-micro-height: 38px; }
.br-item:has(.br-chart[data-available="true"]) .br-item-picture .br-icon { display: none; }
.br-item-time { color: var(--ridrs-text); font: 500 var(--ridrs-size-body) var(--ridrs-font-mono); }
.br-item-mark { grid-column: -2; }
.br-item-facts { display: flex; flex-wrap: wrap; color: var(--ridrs-text-muted); font-size: 13px;
  font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.br-item-facts span + span::before { content: "·"; margin: 0 8px; }
.br-item-preview { height: 48px; }
.br-item-preview .br-profile { width: 100%; height: 48px; }
.br-item-preview .br-chart { width: 100%; --wc-micro-height: 48px; }
.br-item-mark { display: grid; place-items: center; width: 26px; height: 26px; border: 1.5px solid rgb(148 170 205 / .4);
  border-radius: 50%; }
.br-item-mark .br-icon { width: 16px; height: 16px; stroke-width: 3; }
.br-item[aria-pressed="true"] .br-item-mark { border-color: var(--ridrs-accent); background: var(--ridrs-accent);
  color: var(--ridrs-accent-text); }
.br-nothing { margin: 0; padding: 40px 16px; color: var(--ridrs-text-muted); text-align: center; }
.br-credit { display: block; padding: 10px 8px 2px; color: var(--ridrs-text-muted); font-size: 11px; }
.br-picked { flex: 1; min-width: 0; margin: 0; overflow: hidden; color: var(--ridrs-text-muted); font-size: 14px;
  text-align: center; text-overflow: ellipsis; white-space: nowrap; }
.br-picked strong { color: var(--ridrs-text); font-weight: 500; }

/* The footer is the kit's dialog footer (pv-dialog-foot) with its lg buttons (ADR 0152). */
.br-footer .pv-button { white-space: nowrap; }

@media (max-width: 767px) {
  .br-select-head { grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 10px 12px; }
  .br-heading { justify-content: space-between; gap: 4px; }
  .br-select-title { font-size: var(--ridrs-size-title); }
  .br-select-head .br-hint:not([data-warn]) { display: none; }
  .br-item, [data-picker="workout"] .br-item { grid-template-columns: 54px minmax(0, 1fr) 26px;
    gap: 4px 10px; padding-right: 10px; }
  .br-item-picture { width: 54px; grid-row: 1 / span 2; }
  .br-item-caption { font-size: var(--ridrs-size-body); }
  .br-item-mark { grid-row: 1 / span 2; }
  .br-item-time { grid-column: 2; font-size: var(--ridrs-size-small); }
  .br-item-time:empty, .br-item-preview { display: none; }
  [data-picker="workout"] .br-item-preview { display: block; grid-row: 1 / span 2; margin-inline: 4px; }
  [data-picker="workout"] .br-item-picture { grid-row: 1 / span 2; }
  .br-picked { order: -1; flex: 1 0 100%; max-height: 72px; }
  .br-select + .br-footer { display: grid; grid-template-columns: auto minmax(0, 1fr);
    gap: 8px; padding-block: 10px; }
  .br-select + .br-footer .br-picked { grid-column: 1 / -1; }
  .br-select + .br-footer .br-picked:empty { display: none; }
  .br-select + .br-footer .pv-dialog-foot-end { display: contents; }
  .br-select + .br-footer .pv-dialog-foot-end > :not(.pv-primary) { grid-column: 1 / -1; order: -1; justify-self: center; }
  .br-select + .br-footer .pv-button { padding-inline: 12px; min-height: 48px; font-size: var(--ridrs-size-body); }
}
@media (max-height: 580px) {
  .br-filters { flex-wrap: nowrap; }
  .br-filters .pv-chip { flex: none; }
  .br-select-head { padding-block: 8px; gap: 8px; }
  .br-select-head .br-hint:not([data-warn]) { display: none; }
}
@media (max-height: 520px) {
  .br-select { overflow: auto; }
  .br-list { flex: 1 0 104px; }
  .br-select + .br-footer { padding-block: 6px; }
  .br-select + .br-footer .pv-button { min-height: var(--ridrs-control); }
}
@media (prefers-reduced-motion: reduce) { .br-item { transition: none; } }
`;
