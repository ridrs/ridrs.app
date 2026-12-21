// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The look of the briefing: the design tokens of the main screen (ADR 0058, 0074), so light and
 * dark follow the app. On the ride path (AGENTS.md rule 12) the focused control always has the
 * focus ring; a chosen option is marked by a filled edge and a check, never by a ring, so no element
 * looks focused unless it is. Rows, items and Remove draw their own highlight in place of the
 * shell's (`data-highlight="delegate"`, ADR 0107): the ring for the focus, a brighter look for hover.
 */

import { SELECTION_CSS } from '@ridrs/ui-selection';

/** While the pointer is in use and seen: at other times nothing is hovered, wherever it rests. */
const POINTER = ':root[data-input-mode="pointer"]:not([data-cursor-hidden])';

const CSS = `${SELECTION_CSS}
.br-stage, .br-stage * { box-sizing: border-box; }
/* Over the bar and the page (z 3), under the main screen's own dialogs (z 10), such as the pairing. */
.br-stage { position: fixed; inset: 0; z-index: 5; --br-top: max(24px, var(--ridrs-title-bar, 0px));
  display: grid; place-items: center; grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  padding: var(--br-top) 40px 24px;
  color: var(--ridrs-text); font: 500 16px/1.3 var(--ridrs-font-text); }
/* The frame's size comes from the window alone, never from what it shows: the header and the footer
   have their heights, the content takes the rest and scrolls inside it. So the panels and the
   selections swap in one and the same place. */
.br-dialog { --br-x: var(--ridrs-space-6); --pv-inset-x: var(--br-x); --br-gap: 12px;
  --br-h: min(782px, 100vh - var(--br-top) - 24px); --br-head: clamp(140px, var(--br-h) * .26, 204px);
  position: relative; isolation: isolate; display: grid;
  grid-template: var(--br-head) minmax(0, 1fr) auto / minmax(0, 1fr);
  width: min(1328px, 100%); height: var(--br-h);
  background: radial-gradient(60% 40% at 90% 100%, rgb(204 255 0 / .07), transparent), var(--ridrs-bg); }

/* The header: the picture reaches a little under the first panel and fades out there. The title,
   the bar under it and the line below are the dialog header of every dialog. */
.br-header { display: flex; flex-direction: column; justify-content: center; padding: 0 var(--br-x); }
.br-picture { position: absolute; z-index: -1; top: 0; left: 0; right: 0; height: calc(var(--br-head) + 50px);
  mask-image: linear-gradient(#000 70%, transparent); -webkit-mask-image: linear-gradient(#000 70%, transparent); }
.br-picture img { position: absolute; top: 0; right: 0; width: 72%; height: 100%; object-fit: cover;
  object-position: 50% 45%; filter: brightness(1.45) saturate(1.15); }
.br-picture::after { content: ""; position: absolute; inset: 0; background:
  linear-gradient(115deg, transparent 33%, rgb(16 28 50 / .6) 33% 36%, transparent 36% 39%, rgb(16 28 50 / .6) 39% 42%, transparent 42%),
  linear-gradient(90deg, #101c33 28%, rgb(16 28 51 / .75) 42%, transparent 66%); }
.br-logo { width: 126px; height: auto; }

.br-dialog > :is(.br-body, .br-select) { margin-bottom: var(--ridrs-space-3); }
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
/* The length of a template (ADR 0174) under the workout's name, above the row's own button. */
.br-section > .br-length { position: relative; z-index: 1; grid-column: 2; grid-row: 4; justify-self: start; margin-top: 6px; }
:root[data-input-mode="keyboard"] .br-length [role="spinbutton"]:focus { outline: var(--ridrs-focus-ring); outline-offset: -2px; }
.br-section > .br-preview { grid-column: 3; grid-row: 1 / -1; align-self: center; display: grid;
  align-items: center; justify-items: center; min-width: 0; }
.br-section > .br-change { grid-column: 4; grid-row: 1 / -1; align-self: center; }
.br-value { margin: 0; overflow: hidden; font-size: 23px; line-height: 1.25; text-overflow: ellipsis; white-space: nowrap; }
.br-meta [role] { white-space: normal; overflow-wrap: anywhere; }
.br-meta [role="alert"] { color: var(--ridrs-danger); }
.br-meta { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 4px 0 0; color: var(--ridrs-text-muted); font-size: 17px; font-weight: 400; }
.br-meta span { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.br-meta .br-icon { width: 18px; height: 18px; }
.br-profile { width: 100%; height: 116px; }
.br-chart { width: 100%; --wc-micro-height: 72px; }
.br-empty { display: flex; gap: 6px; }
.br-empty i { width: 42px; height: 4px; border-radius: 2px; background: rgb(148 170 205 / .28); }
.br-empty i:nth-child(2) { width: 70px; }
.br-empty i:nth-child(3) { width: 28px; }
.br-problem { margin: 0; padding: 10px 14px; border-left: 3px solid var(--ridrs-danger);
  background: var(--ridrs-surface-raised); border-radius: var(--ridrs-radius-sm); color: var(--ridrs-danger); font-size: 14px; }

.br-dialog .pv-button { white-space: nowrap; }
/* A quiet label and a chevron: the row itself is what is pressed, through the button's ::after. */
.br-change { display: flex; align-items: center; justify-content: flex-end; gap: 12px; min-height: 48px; padding: 0;
  border: 0; background: none; color: var(--ridrs-text-muted); font: inherit; font-size: 16px; cursor: pointer;
  white-space: nowrap; transition: color var(--ridrs-ease); }
.br-change::after { content: ""; position: absolute; inset: -1px; border-radius: var(--ridrs-radius-lg); }
/* The app's controls show the arrow (boot.css). A whole row that can be pressed says so with the hand,
   unless the cursor is hidden in fullscreen. */
:root:not([data-cursor-hidden]) :is(.br-change, .br-remove, .br-load) { cursor: pointer !important; }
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
.br-load { z-index: 1; grid-column: 5; grid-row: 1 / -1; place-self: center; display: grid; place-items: center;
  width: 44px; height: 44px; padding: 0; border: 1px solid transparent; border-radius: var(--ridrs-radius);
  background: none; color: var(--ridrs-text-muted); cursor: pointer;
  transition: color var(--ridrs-ease), background var(--ridrs-ease); }
:root[data-input-mode="keyboard"] :is(.br-remove, .br-load, .br-item):focus { outline: var(--ridrs-focus-ring); outline-offset: 2px; }
${POINTER} .br-load:hover { border-color: rgb(148 170 205 / .55); background: rgb(148 170 205 / .12); color: var(--ridrs-text); }
${POINTER} .br-remove:hover {
  border-color: rgb(255 90 110 / .45); background: rgb(255 90 110 / .12); color: var(--ridrs-danger); }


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

.br-icon[data-icon="play"] { fill: currentColor; }
.br-trainer, .br-download, .br-choices { display: flex; align-items: center; flex-wrap: wrap;
  gap: var(--ridrs-space-2) var(--ridrs-space-3); color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small); }
.br-trainer { justify-content: center; }
/* Keep download controls above the Change button's full-row hit area. */
.br-download { grid-column: 2 / -1; margin-top: var(--ridrs-space-2); overflow-wrap: anywhere; }
.br-choices { position: relative; z-index: 1; }
@media (min-width: 768px) {
  .br-body + .br-footer { display: grid; grid-template-columns: 1fr auto 1fr; }
  .br-body + .br-footer > .pv-button { justify-self: start; }
  .br-body + .br-footer > .pv-dialog-foot-end { grid-column: 3; }
}

@media (max-height: 860px) {
  .br-dialog { --br-gap: 10px; }
  .br-profile { height: 84px; }
  .br-chart { --wc-micro-height: 56px; }
  .br-summary dl { padding: 11px 0; }
}
@media (max-width: 1100px) {
  .br-stage { padding-inline: 16px; }
  .br-dialog { --br-x: var(--ridrs-space-4); }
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
}
@media (max-width: 767px) {
  .br-stage { padding: 0; }
  .br-dialog { --br-h: 100vh; --br-head: 140px; width: 100%; border: 0; border-radius: 0; }
  .br-section { grid-template-columns: 34px minmax(0, 1fr) 44px; grid-template-rows: none; row-gap: 2px; }
  .br-section > h2 { grid-row: 1; }
  .br-section > .br-value { grid-row: 2; }
  .br-section > .br-meta { grid-row: 3; }
  .br-section > .br-icon { grid-row: 1 / span 2; width: 32px; height: 32px; }
  .br-section > .br-preview, .br-section > .br-change { grid-column: 1 / -1; grid-row: auto; margin-top: 8px; }
  .br-section > .br-preview:empty { display: none; }
  .br-section > .br-change { justify-content: flex-start; }
  .br-section > :is(.br-remove, .br-load) { grid-column: 3; grid-row: 1 / span 2; }
  .br-summary dl { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 12px; }
  .br-download { grid-column: 1 / -1; }
  .br-trainer { order: -1; flex: 1 0 100%; }
}
@media (max-height: 520px) {
  .br-dialog:has(> .br-select) { --br-head: 62px; }
  .br-dialog:has(> .br-select) .pv-dialog-head { padding-bottom: 0; }
  .br-dialog:has(> .br-select) .pv-dialog-head h1 { font-size: var(--ridrs-size-value); }
  .br-dialog:has(> .br-select) :is(.pv-dialog-over, .pv-dialog-intro),
  .br-dialog:has(> .br-select) .pv-dialog-head::after { display: none; }
}
@media (prefers-reduced-motion: reduce) { .br-section, .br-change, .br-remove, .br-load { transition: none; } }
`;

export function BriefingStyles() {
  return <style>{CSS}</style>;
}
