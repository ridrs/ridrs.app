// SPDX-License-Identifier: AGPL-3.0-or-later

/** While the pointer is in use and seen: at other times nothing is hovered, wherever it rests. */
const POINTER = ':root[data-input-mode="pointer"]:not([data-cursor-hidden])';

/**
 * The look of a selection, in the briefing's design (ADR 0130) and on the main screen's tokens. The
 * page sets `--br-x`, the inset of the head, the list and the footer. A chosen row is marked by a
 * filled edge and a check, never by a ring: the ring is the focus alone (AGENTS.md rule 12).
 */
export const SELECTION_CSS = `
.br-icon { flex: none; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8;
  stroke-linecap: round; stroke-linejoin: round; }

.br-hint { margin: 0; color: var(--ridrs-text-muted); font-size: 14px; }

.br-button { display: inline-flex; align-items: center; justify-content: center; gap: 12px; padding: 8px 14px;
  border: 1px solid rgb(148 170 205 / .25); border-radius: var(--ridrs-radius); background: #17233a;
  color: inherit; font: inherit; font-size: 14px; cursor: pointer; white-space: nowrap;
  transition: background var(--ridrs-ease), filter var(--ridrs-ease); }
${POINTER} .br-button:hover:not(:disabled) { background: #213353; }
.br-button:disabled { opacity: .5; cursor: default; }

:root[data-input-mode="keyboard"] .br-item:focus { outline: var(--ridrs-focus-ring); outline-offset: 2px; }

/* Selecting a route or a workout: the head stands, as high with filters as without, the list scrolls,
   and every row is as high. */
.br-select { display: flex; flex-direction: column; min-height: 0; padding: 4px var(--br-x); }
.br-select-head { flex: none; display: grid; grid-template-columns: minmax(270px, 1fr) minmax(0, auto) minmax(200px, 300px);
  align-items: center; gap: 10px 24px; height: 70px; padding: 12px 18px; border: 1px solid rgb(148 170 205 / .2);
  border-radius: var(--ridrs-radius-lg) var(--ridrs-radius-lg) 0 0;
  background: linear-gradient(100deg, rgb(26 44 78 / .94), rgb(14 24 42 / .94) 70%); }
.br-select-title { margin: 0 0 2px; font-size: 22px; line-height: 1.1; }
.br-select-head .br-hint { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Why something must be selected anew, or why a choice was not taken: it stands out from the subtitle. */
.br-select-head .br-hint[data-warn] { color: var(--ridrs-warn); white-space: normal; }
.br-search { position: relative; }
.br-search .br-icon { position: absolute; left: 12px; top: 50%; translate: 0 -50%; color: var(--ridrs-text-muted);
  pointer-events: none; }
.br-search input { width: 100%; height: 42px; padding: 0 12px 0 42px; border: 1px solid rgb(148 170 205 / .25);
  border-radius: var(--ridrs-radius); background: rgb(7 11 20 / .7); color: inherit; font: inherit; font-size: 15px;
  appearance: none; -webkit-appearance: none; }
.br-search input::placeholder { color: var(--ridrs-text-muted); }
.br-search { grid-column: 3; grid-row: 1; }
.br-filters { grid-column: 2; grid-row: 1; min-width: 0; display: flex; gap: 8px; overflow-x: auto; margin: -5px; padding: 5px; }
.br-filter { flex: none; padding: 5px 14px; border: 1px solid rgb(148 170 205 / .25);
  border-radius: var(--ridrs-radius-sm); background: transparent; color: var(--ridrs-text-muted); font: inherit;
  font-size: 13px; cursor: pointer; }
${POINTER} .br-filter:not([aria-pressed="true"]):hover { background: #17233a; color: var(--ridrs-text); }
.br-filter[aria-pressed="true"] { border-color: var(--ridrs-text); background: var(--ridrs-text); color: var(--ridrs-accent-text); }
.br-list { flex: 1; min-height: 0; overflow: hidden auto; scrollbar-gutter: stable; overscroll-behavior: contain;
  padding: 8px; border: 1px solid rgb(148 170 205 / .2); border-top: 0;
  border-radius: 0 0 var(--ridrs-radius-lg) var(--ridrs-radius-lg); background: rgb(7 11 20 / .72); }
.br-list ul { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.br-item { display: grid; grid-template-columns: 84px minmax(0, 1fr) minmax(0, 280px) 26px; align-items: center;
  gap: 18px; width: 100%; height: 72px; padding: 8px 16px 8px 8px; border: 1px solid rgb(148 170 205 / .16);
  border-radius: var(--ridrs-radius); background: #101a2e; color: inherit; font: inherit; text-align: left;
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
.br-item-caption { overflow: hidden; font-size: 17px; line-height: 1.3; text-overflow: ellipsis; white-space: nowrap; }
.br-item-facts { display: flex; height: 18px; overflow: hidden; color: var(--ridrs-text-muted); font-size: 13px;
  font-variant-numeric: tabular-nums; white-space: nowrap; }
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

.br-footer { min-height: 0; display: flex; align-items: center; justify-content: space-between; gap: 20px;
  padding: 0 var(--br-x); }
.br-back { justify-content: flex-start; gap: 28px; min-width: 174px; min-height: 64px; padding: 0 30px;
  border-radius: var(--ridrs-radius-lg); font-size: 18px; }
.br-primary { min-width: 276px; min-height: 64px; padding: 0 32px; border: 0; border-radius: var(--ridrs-radius-lg);
  background: var(--ridrs-accent); color: var(--ridrs-accent-text); font-size: 22px;
  box-shadow: 0 8px 36px rgb(204 255 0 / .2); }
${POINTER} .br-primary:hover:not(:disabled) { background: var(--ridrs-accent); filter: brightness(1.1); }
.br-primary .br-icon { width: 26px; height: 26px; }

@media (max-height: 860px) {
  .br-back, .br-primary { min-height: 54px; }
}
@media (max-width: 1100px) {
  .br-select-head { grid-template: auto 32px / minmax(0, 1fr) minmax(180px, 300px); align-content: center; height: 112px; }
  .br-search { grid-column: 2; }
  .br-filters { grid-column: 1 / -1; grid-row: 2; }
  .br-back { min-width: 0; gap: 12px; padding: 0 20px; }
  .br-primary { min-width: 0; }
}
@media (max-width: 767px) {
  .br-select-head { grid-template: auto 42px 32px / minmax(0, 1fr); height: 160px; padding: 10px 14px; }
  .br-search { grid-column: 1; grid-row: 2; }
  .br-filters { grid-row: 3; }
  .br-item { grid-template-columns: 54px minmax(0, 1fr) 26px; gap: 12px; }
  .br-item-picture { width: 54px; }
  .br-item-preview { display: none; }
  .br-footer { flex-wrap: wrap; align-content: center; gap: 8px; }
  .br-picked { order: -1; flex: 1 0 100%; max-height: 72px; }
  .br-primary { flex: 1; }
}
@media (prefers-reduced-motion: reduce) { .br-button, .br-item { transition: none; } }
`;
