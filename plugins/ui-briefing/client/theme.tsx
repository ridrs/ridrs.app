// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The look of the briefing: the design tokens of the main screen (ADR 0058, 0074), so light and
 * dark follow the app. On the ride path (AGENTS.md rule 12) the focused control always has the
 * focus ring; a chosen option is marked by a filled edge and a check, never by a ring, so no element
 * looks focused unless it is. Rows, items and Remove draw their own highlight in place of the
 * shell's (`data-highlight="delegate"`, ADR 0107): the ring for the focus, a brighter look for hover.
 */

/** While the pointer is in use and seen: at other times nothing is hovered, wherever it rests. */
const POINTER = ':root[data-input-mode="pointer"]:not([data-cursor-hidden])';

const CSS = `
.br-stage, .br-stage * { box-sizing: border-box; }
/* Over the bar and the page (z 3), under the main screen's own dialogs (z 10), such as the pairing. */
.br-stage { position: fixed; inset: 0; z-index: 5; --br-top: max(24px, var(--ridrs-title-bar, 0px));
  display: grid; place-items: center; grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  padding: var(--br-top) 40px 24px;
  background: rgb(4 8 16 / .66); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
  color: var(--ridrs-text); font: 500 16px/1.3 var(--ridrs-font-text); }
/* The frame's size comes from the window alone, never from what it shows: the header and the footer
   have their heights, the content takes the rest and scrolls inside it. So the panels and the
   selections swap in one and the same place. */
.br-dialog { --br-x: 38px; --br-gap: 12px; --br-foot: 102px;
  --br-h: min(782px, 100vh - var(--br-top) - 24px); --br-head: clamp(140px, var(--br-h) * .26, 204px);
  position: relative; isolation: isolate; display: grid;
  grid-template: var(--br-head) minmax(0, 1fr) var(--br-foot) / minmax(0, 1fr);
  width: min(1328px, 100%); height: var(--br-h); overflow: hidden;
  border: 1px solid rgb(148 170 205 / .42); border-radius: var(--ridrs-radius-lg);
  background: radial-gradient(60% 40% at 90% 100%, rgb(204 255 0 / .07), transparent), #0a101c;
  box-shadow: 0 24px 80px rgb(0 0 0 / .6); }
.br-icon { flex: none; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8;
  stroke-linecap: round; stroke-linejoin: round; }

/* The header: the picture reaches a little under the first panel and fades out there. */
.br-header { display: flex; flex-direction: column; justify-content: center; align-items: flex-start;
  padding: 0 90px 0 calc(var(--br-x) + 22px); }
.br-picture { position: absolute; z-index: -1; top: 0; left: 0; right: 0; height: calc(var(--br-head) + 50px);
  mask-image: linear-gradient(#000 70%, transparent); -webkit-mask-image: linear-gradient(#000 70%, transparent); }
.br-picture img { position: absolute; top: 0; right: 0; width: 72%; height: 100%; object-fit: cover;
  object-position: 50% 45%; filter: brightness(1.45) saturate(1.15); }
.br-picture::after { content: ""; position: absolute; inset: 0; background:
  linear-gradient(115deg, transparent 33%, rgb(16 28 50 / .6) 33% 36%, transparent 36% 39%, rgb(16 28 50 / .6) 39% 42%, transparent 42%),
  linear-gradient(90deg, #101c33 28%, rgb(16 28 51 / .75) 42%, transparent 66%); }
.br-logo { width: 126px; height: auto; margin-bottom: 12px; }
.br-title { margin: 0; font-size: clamp(34px, 4.8vh, 46px); line-height: 1; letter-spacing: -.01em; }
.br-title::after { content: ""; display: block; width: 72%; height: 2px; margin-top: 7px;
  background: linear-gradient(90deg, transparent, var(--ridrs-accent), transparent); }
.br-subtitle { margin: 6px 0 0; color: var(--ridrs-text-muted); font-size: clamp(15px, 2.2vh, 21px);
  font-style: italic; font-weight: 400; }
.br-close { position: absolute; top: 18px; right: 20px; display: grid; place-items: center; width: 50px; height: 50px;
  padding: 0; border: 0; border-radius: 50%; background: #101c33; color: inherit; cursor: pointer; }

.br-body { display: flex; flex-direction: column; gap: var(--br-gap); min-height: 0;
  padding: 4px var(--br-x); overflow: hidden auto; }
.br-body > * { flex: none; }
/* The two rows share the room that is left alike, and are never lower than what they show. */
.br-body > .br-section { flex: 1 0 0; }
.br-section, .br-summary { border: 1px solid rgb(148 170 205 / .2); border-radius: var(--ridrs-radius-lg); }
/* Icon, texts, preview, change, remove: the same columns in both rows, so they line up. */
.br-section { position: relative; display: grid; grid-template-columns: 54px minmax(0, 1.15fr) minmax(0, 1fr) 190px 44px;
  grid-template-rows: 1fr auto auto auto 1fr; column-gap: 24px; padding: 10px 16px 10px 28px;
  background: linear-gradient(100deg, rgb(26 44 78 / .94), rgb(14 24 42 / .94) 70%); }
.br-section > .br-icon { grid-column: 1; grid-row: 1 / -1; align-self: center; width: 50px; height: 50px;
  stroke-width: 1.3; color: var(--ridrs-info); }
.br-section > h2, .br-section > .br-value, .br-section > .br-meta { grid-column: 2; }
/* The texts stand in the middle rows, so the preview's height goes above and below them alike. */
.br-section > h2 { grid-row: 2; margin: 0 0 6px; }
.br-section > .br-value { grid-row: 3; }
.br-section > .br-meta { grid-row: 4; }
.br-section > .br-preview { grid-column: 3; grid-row: 1 / -1; align-self: center; display: grid;
  align-items: center; justify-items: center; min-width: 0; }
.br-section > .br-change { grid-column: 4; grid-row: 1 / -1; align-self: center; }
.br-value { margin: 0; overflow: hidden; font-size: 23px; line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
.br-meta { display: flex; gap: 14px; margin: 4px 0 0; color: var(--ridrs-text-muted); font-size: 17px; font-weight: 400; }
.br-meta span { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.br-meta .br-icon { width: 18px; height: 18px; }
.br-profile { width: 100%; height: 116px; }
.br-chart { width: 100%; --wc-micro-height: 72px; }
.br-item-preview .br-chart { --wc-micro-height: 48px; }
.br-empty { display: flex; gap: 6px; }
.br-empty i { width: 42px; height: 4px; border-radius: 2px; background: rgb(148 170 205 / .28); }
.br-empty i:nth-child(2) { width: 70px; }
.br-empty i:nth-child(3) { width: 28px; }
.br-hint { margin: 0; color: var(--ridrs-text-muted); font-size: 14px; }
.br-problem { margin: 0; padding: 10px 14px; border-left: 3px solid var(--ridrs-danger);
  background: var(--ridrs-surface-raised); border-radius: var(--ridrs-radius-sm); color: var(--ridrs-danger); font-size: 14px; }

.br-button { display: inline-flex; align-items: center; justify-content: center; gap: 12px; padding: 8px 14px;
  border: 1px solid rgb(148 170 205 / .25); border-radius: var(--ridrs-radius); background: #17233a;
  color: inherit; font: inherit; font-size: 14px; cursor: pointer; white-space: nowrap;
  transition: background var(--ridrs-ease), filter var(--ridrs-ease); }
${POINTER} .br-button:hover:not(:disabled) { background: #213353; }
.br-button:disabled { opacity: .5; cursor: default; }
/* A quiet label and a chevron: the row itself is what is pressed, through the button's ::after. */
.br-change { display: flex; align-items: center; justify-content: flex-end; gap: 12px; min-height: 48px; padding: 0;
  border: 0; background: none; color: var(--ridrs-text-muted); font: inherit; font-size: 16px; cursor: pointer;
  white-space: nowrap; transition: color var(--ridrs-ease); }
.br-change::after { content: ""; position: absolute; inset: -1px; border-radius: var(--ridrs-radius-lg); }
/* The app's controls show the arrow (boot.css). A whole row that can be pressed says so with the hand,
   unless the cursor is hidden in fullscreen. */
:root:not([data-cursor-hidden]) :is(.br-change, .br-remove) { cursor: pointer !important; }
.br-section { transition: border-color var(--ridrs-ease), filter var(--ridrs-ease); }
/* The focus rings the whole row, and a pointer only brightens it; over Remove the row stays as it is. */
:root[data-input-mode="keyboard"] .br-change:focus::after { outline: var(--ridrs-focus-ring); }
${POINTER} .br-section:has(> .br-change:hover) {
  border-color: rgb(148 170 205 / .55); filter: brightness(1.14); }
${POINTER} .br-change:hover { color: var(--ridrs-text); }
.br-remove { z-index: 1; grid-column: 5; grid-row: 1 / -1; place-self: center; display: grid; place-items: center;
  width: 44px; height: 44px; padding: 0; border: 1px solid transparent; border-radius: var(--ridrs-radius);
  background: none; color: var(--ridrs-text-muted); cursor: pointer;
  transition: color var(--ridrs-ease), background var(--ridrs-ease); }
:root[data-input-mode="keyboard"] :is(.br-remove, .br-item):focus { outline: var(--ridrs-focus-ring); outline-offset: 2px; }
${POINTER} .br-remove:hover {
  border-color: rgb(255 90 110 / .45); background: rgb(255 90 110 / .12); color: var(--ridrs-danger); }

/* Selecting a route or a workout: the head stands, as high with filters as without, the list scrolls,
   and every row is as high. */
.br-select { display: flex; flex-direction: column; min-height: 0; padding: 4px var(--br-x); }
.br-select-head { flex: none; display: grid; grid-template-columns: minmax(270px, 1fr) minmax(0, auto) minmax(200px, 300px);
  align-items: center; gap: 10px 24px; height: 70px; padding: 12px 18px; border: 1px solid rgb(148 170 205 / .2);
  border-radius: var(--ridrs-radius-lg) var(--ridrs-radius-lg) 0 0;
  background: linear-gradient(100deg, rgb(26 44 78 / .94), rgb(14 24 42 / .94) 70%); }
.br-select-title { margin: 0 0 2px; font-size: 22px; line-height: 1.1; }
.br-select-head .br-hint { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
${POINTER} .br-item:hover { border-color: rgb(148 170 205 / .5); background: #1a2945; }
/* Selected is volt with a check; cyan is the focus alone, and hover only brightens. */
.br-item[aria-pressed="true"] { border-color: var(--ridrs-accent);
  background: linear-gradient(90deg, rgb(204 255 0 / .13), rgb(204 255 0 / .03) 60%), #101a2e; }
${POINTER} .br-item[aria-pressed="true"]:hover { border-color: var(--ridrs-accent); background: linear-gradient(90deg, rgb(204 255 0 / .17), rgb(204 255 0 / .05) 60%), #1a2945; }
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
.br-item-preview .br-profile { height: 48px; }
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

.br-summary { background: rgb(14 21 35 / .9); }
.br-summary dl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 0; padding: 18px 0; }
.br-summary dl > div { display: grid; grid-template-columns: 36px minmax(0, 1fr); column-gap: 18px;
  align-items: center; padding: 0 12px 0 28px; }
.br-summary dl > div + div { border-left: 1px solid rgb(148 170 205 / .4); }
.br-summary .br-icon, .br-bars { grid-row: 1 / span 2; width: 34px; height: 34px; stroke-width: 1.4; }
.br-summary dt { color: var(--ridrs-text-muted); font-size: 13px; font-weight: 400; letter-spacing: .06em; text-transform: uppercase; }
.br-summary dd { margin: 0; font-size: 22px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.br-bars { display: flex; align-items: flex-end; gap: 3px; }
.br-bars i { width: 8px; height: 45%; background: #3a465b; }
.br-bars i:nth-child(2) { height: 72%; }
.br-bars i:nth-child(3) { height: 100%; }
.br-summary .br-difficulty { display: flex; align-items: center; gap: 14px; font-size: 17px; }
.br-dots { display: flex; gap: 7px; }
.br-dots i { width: 12px; height: 12px; border-radius: 50%; background: #79869b; }
.br-bars i[data-on="true"], .br-dots i[data-on="true"] { background: var(--ridrs-accent); }

.br-footer { min-height: 0; display: flex; align-items: center; justify-content: space-between; gap: 20px;
  padding: 0 var(--br-x); }
.br-back { justify-content: flex-start; gap: 28px; min-width: 174px; min-height: 64px; padding: 0 30px;
  border-radius: var(--ridrs-radius-lg); font-size: 18px; }
.br-primary { min-width: 276px; min-height: 64px; padding: 0 32px; border: 0; border-radius: var(--ridrs-radius-lg);
  background: var(--ridrs-accent); color: var(--ridrs-accent-text); font-size: 22px;
  box-shadow: 0 8px 36px rgb(204 255 0 / .2); }
${POINTER} .br-primary:hover:not(:disabled) { background: var(--ridrs-accent); filter: brightness(1.1); }
.br-primary .br-icon { width: 26px; height: 26px; }
.br-icon[data-icon="play"] { fill: currentColor; }
.br-ready { flex: 1; display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 22px; min-width: 0;
  max-height: 100%; padding: 4px; overflow-y: auto; font-size: 13px; }
.br-row, .br-status, .br-choices { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
.br-status { position: relative; padding-left: 18px; color: var(--ridrs-text-muted); }
.br-status strong { color: var(--ridrs-text); font-weight: 500; }
.br-status::before { content: ''; position: absolute; left: 0; width: 9px; height: 9px; border-radius: 50%;
  background: var(--ridrs-accent); }
.br-status[data-ok="false"]::before { background: transparent; box-shadow: inset 0 0 0 2px var(--ridrs-text-muted); }
.br-ready .br-button { padding: 5px 12px; font-size: 13px; }

@media (max-height: 860px) {
  .br-dialog { --br-gap: 10px; --br-foot: 78px; }
  .br-profile { height: 84px; }
  .br-chart { --wc-micro-height: 56px; }
  .br-summary dl { padding: 11px 0; }
  .br-back, .br-primary { min-height: 54px; }
}
@media (max-width: 1100px) {
  .br-select-head { grid-template: auto 32px / minmax(0, 1fr) minmax(180px, 300px); align-content: center; height: 112px; }
  .br-search { grid-column: 2; }
  .br-filters { grid-column: 1 / -1; grid-row: 2; }
  .br-stage { padding-inline: 16px; }
  .br-dialog { --br-x: 18px; }
  .br-section { grid-template-columns: 40px minmax(0, 1.3fr) minmax(0, 1fr) 168px 44px; column-gap: 14px; padding-left: 16px; }
  .br-section > .br-icon { width: 38px; height: 38px; }
  .br-change { font-size: 15px; }
  .br-summary dl > div { grid-template-columns: 26px minmax(0, 1fr); column-gap: 10px; padding: 0 8px 0 14px; }
  .br-summary .br-icon, .br-bars { width: 26px; height: 26px; }
  .br-summary dd { font-size: 18px; }
  .br-bars { gap: 2px; }
  .br-bars i { width: 6px; }
  .br-summary .br-difficulty { gap: 8px; font-size: 14px; }
  .br-dots { gap: 3px; }
  .br-dots i { width: 8px; height: 8px; }
  .br-back { min-width: 0; gap: 12px; padding: 0 20px; }
  .br-primary { min-width: 0; }
}
@media (max-width: 767px) {
  .br-stage { padding: 0; }
  .br-dialog { --br-h: 100vh; --br-head: 140px; --br-foot: 152px; width: 100%; border: 0; border-radius: 0; }
  .br-header { padding-left: 18px; padding-right: 76px; }
  .br-title { font-size: 30px; }
  .br-section { grid-template-columns: 34px minmax(0, 1fr) 44px; grid-template-rows: none; row-gap: 2px; }
  .br-section > h2 { grid-row: 1; }
  .br-section > .br-value { grid-row: 2; }
  .br-section > .br-meta { grid-row: 3; }
  .br-select-head { grid-template: auto 42px 32px / minmax(0, 1fr); height: 160px; padding: 10px 14px; }
  .br-search { grid-column: 1; grid-row: 2; }
  .br-filters { grid-row: 3; }
  .br-item { grid-template-columns: 54px minmax(0, 1fr) 26px; gap: 12px; }
  .br-item-picture { width: 54px; }
  .br-item-preview { display: none; }
  .br-section > .br-icon { grid-row: 1 / span 2; width: 32px; height: 32px; }
  .br-section > .br-preview, .br-section > .br-change { grid-column: 1 / -1; grid-row: auto; margin-top: 8px; }
  .br-section > .br-preview:empty { display: none; }
  .br-section > .br-change { justify-content: flex-start; }
  .br-section > .br-remove { grid-column: 3; grid-row: 1 / span 2; }
  .br-summary dl { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 12px; }
  .br-footer { flex-wrap: wrap; align-content: center; gap: 8px; }
  .br-ready, .br-picked { order: -1; flex: 1 0 100%; max-height: 72px; }
  .br-primary { flex: 1; }
}
@media (prefers-reduced-motion: reduce) { .br-button, .br-item, .br-section, .br-change, .br-remove { transition: none; } }
`;

export function BriefingStyles() {
  return <style>{CSS}</style>;
}
