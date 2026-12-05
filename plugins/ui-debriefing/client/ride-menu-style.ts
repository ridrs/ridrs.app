// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The ride menu (ADR 0147) in the unified look (docs/design/unified): dark navy panels with a hairline
 * edge, the lime accent for the one primary action, cyan labels. Its size comes from the window
 * alone, so the dashboard and the choice of a workout or route swap in one and the same frame.
 */
export const RIDE_MENU_CSS = `
.rm { --rm-gap: 14px; --rm-panel: linear-gradient(160deg, #111d33, #0b1424);
  --rm-edge: 1px solid rgb(148 170 205 / .2);
  box-sizing: border-box; display: grid; grid-template-rows: auto auto minmax(0, 1fr); gap: var(--rm-gap);
  position: relative; height: 100%; min-height: 0; padding: 24px 28px 24px 36px; overflow: hidden;
  background: radial-gradient(60% 40% at 90% 100%, rgb(204 255 0 / .05), transparent), #0a101c;
  color: var(--ridrs-text); font: 500 15px/1.3 var(--ridrs-font-text); }
.rm *, .rm *::before, .rm *::after { box-sizing: border-box; }
/* The activity screen's dialog body sizes its row by the content; the ride menu takes the body's
   height instead, so a long list of workouts scrolls inside the frame and Confirm stays in view. */
.as-dialog-body:has(> [data-screen="debriefing"] > .rm) { grid-template-rows: minmax(0, 1fr); }
.rm-icon { flex: none; width: 22px; height: 22px; background: currentColor;
  mask: var(--icon) center / contain no-repeat; -webkit-mask: var(--icon) center / contain no-repeat; }
.rm-num { font-variant-numeric: tabular-nums; }

/* The header in the garage's form (ui-garage, ADR 0126): glyph and title on one line, the sentence that
   says the ride goes on beneath the title, a short accent under it, and the accent at the dialog's
   edge. Close is drawn like the main screen's dialog close. */
.rm::before { content: ""; position: absolute; top: 22px; left: 0; width: 3px; height: 92px;
  border-radius: 0 2px 2px 0; background: var(--ridrs-accent); box-shadow: 0 0 14px rgb(204 255 0 / .55); }
.rm-head { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center;
  column-gap: 20px; row-gap: 6px; padding: 0 56px 18px 0; }
.rm-head::after { content: ""; position: absolute; left: 0; bottom: 0; width: 52px; height: 3px;
  background: var(--ridrs-accent); }
.rm-head .rm-head-icon { width: 46px; height: 46px; }
.rm-head h1 { margin: 0; font-size: 46px; line-height: 1; letter-spacing: .01em; }
.rm-intro { grid-column: 2; margin: 0; color: var(--ridrs-text-muted); }
.rm-close { position: absolute; top: 0; right: 0; display: grid; place-items: center; width: 40px; height: 40px;
  padding: 0; border: 0; border-radius: 50%; background: var(--ridrs-card-quiet); box-shadow: var(--ridrs-edge);
  color: var(--ridrs-text); cursor: pointer; }
.rm-close .rm-icon { width: 18px; height: 18px; }
[data-breakpoint="compact"] .rm-head .rm-head-icon { width: 32px; height: 32px; }
[data-breakpoint="compact"] .rm-head h1 { font-size: 32px; }

/* The strip of the ride's numbers: no cards, hairlines between. */
.rm-strip { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); margin: 0; padding: 12px 6px;
  border: var(--rm-edge); border-radius: var(--ridrs-radius-lg); background: var(--rm-panel); }
.rm-strip > div { display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: auto auto;
  column-gap: 14px; align-items: center; min-width: 0; padding: 2px 18px; }
.rm-strip > div > .rm-icon { grid-row: span 2; }
.rm-strip > div + div { border-left: 1px solid var(--ridrs-line); }
.rm-strip .rm-icon { width: 30px; height: 30px; color: var(--ridrs-text-muted); }
.rm-strip dt { color: var(--ridrs-text-muted); font: 500 var(--ridrs-size-label) var(--ridrs-font-mono);
  letter-spacing: .1em; text-transform: uppercase; }
.rm-strip dd { margin: 2px 0 0; font-size: 26px; font-weight: 600; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.rm-strip dd small { color: var(--ridrs-text-muted); font-size: 16px; font-weight: 500; }

.rm-body { display: grid; grid-template-columns: minmax(280px, 28fr) minmax(0, 72fr); gap: 18px; min-height: 0; }

/* The controls, top to bottom; Back to ride above Finish ride, set apart at the foot. */
.rm-controls { display: flex; flex-direction: column; gap: 10px; min-height: 0; overflow: hidden auto; padding: 3px; }
.rm-primary { display: flex; align-items: center; gap: 12px; min-width: 0; min-height: 56px; padding: 0 18px; border: 0;
  border-radius: var(--ridrs-radius); background: var(--ridrs-accent); color: var(--ridrs-accent-text);
  font: 700 18px var(--ridrs-font-text); white-space: nowrap; cursor: pointer; }
.rm-card { position: relative; display: grid; grid-template-columns: 28px minmax(0, 1fr) 20px; column-gap: 14px;
  align-items: start; width: 100%; padding: 14px 14px 12px 16px; border: var(--rm-edge);
  border-radius: var(--ridrs-radius); background: var(--rm-panel); color: inherit; font: inherit;
  text-align: left; cursor: pointer; }
.rm-card > .rm-icon { margin-top: 4px; width: 26px; height: 26px; }
.rm-card-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.rm-label { color: var(--ridrs-info); font: 600 var(--ridrs-size-label) var(--ridrs-font-mono);
  letter-spacing: .14em; text-transform: uppercase; }
.rm-card-title { font-size: 17px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rm-card-detail { color: var(--ridrs-text-muted); font-size: 13px; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; }
.rm-card-graphic { grid-column: 2; height: 40px; margin-top: 8px; overflow: hidden; pointer-events: none;
  --wc-micro-height: 40px; }
.rm-card-graphic:empty { display: none; }
.rm-chevron { align-self: center; width: 20px; height: 20px; color: var(--ridrs-text-muted); }
.rm-row { display: flex; align-items: center; gap: 14px; min-height: 52px; padding: 0 14px 0 16px;
  border: var(--rm-edge); border-radius: var(--ridrs-radius); background: var(--rm-panel); color: inherit;
  font: 600 17px var(--ridrs-font-text); text-align: left; cursor: pointer; }
.rm-row > span:not(.rm-icon) { flex: 1; }
.rm-finish-area { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px;
  margin-top: auto; padding-top: 14px; border-top: 1px solid var(--ridrs-line); }
.rm-finish { display: flex; align-items: center; gap: 12px; min-width: 0; min-height: 56px; padding: 0 16px;
  border: 1px solid rgb(255 90 110 / .55); border-radius: var(--ridrs-radius);
  background: rgb(255 90 110 / .06); color: var(--ridrs-danger); font: 600 17px var(--ridrs-font-text);
  text-align: left; white-space: nowrap; cursor: pointer; }

/* The analysis: two zone panels side by side, then the chart and the stats (65 : 35). */
.rm-analysis { display: grid; grid-template-rows: minmax(0, 1fr) minmax(0, 1.15fr); gap: 14px; min-height: 0; }
.rm-analysis-row { display: grid; gap: 14px; min-height: 0; }
.rm-analysis-row.rm-zones { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.rm-analysis-row.rm-perf { grid-template-columns: minmax(0, 65fr) minmax(0, 35fr); }
.rm-panel { display: flex; flex-direction: column; gap: 10px; min-height: 0; min-width: 0; padding: 14px 18px;
  border: var(--rm-edge); border-radius: var(--ridrs-radius-lg); background: var(--rm-panel); }
.rm-panel-title { display: flex; align-items: center; gap: 10px; margin: 0;
  font: italic 700 18px var(--ridrs-font-display); letter-spacing: .02em; text-transform: uppercase; }
.rm-panel-title .rm-icon { width: 22px; height: 22px; }
.rm-power-icon { color: var(--ridrs-accent); }
.rm-empty { margin: auto 0; color: var(--ridrs-text-muted); font-size: 14px; text-align: center; }

/* The distributions: the maximum and the average as two quiet figures under the heading (a mono
   label, the number in white, the unit muted, a hairline between), then the histogram: off-white bars
   over muted bands of the zones, the average a faint dashed line. */
.rm-figures { display: flex; align-items: baseline; margin: -4px 0 0; }
.rm-figures > div { display: flex; align-items: baseline; gap: 8px; }
.rm-figures > div + div { margin-left: 16px; padding-left: 16px; border-left: 1px solid var(--ridrs-line); }
.rm-figures dt { color: var(--ridrs-text-muted); font: 500 var(--ridrs-size-label) var(--ridrs-font-mono);
  letter-spacing: .12em; text-transform: uppercase; }
.rm-figures dd { margin: 0; font-size: 20px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; }
.rm-figures dd small { color: var(--ridrs-text-muted); font-size: 13px; font-weight: 500; }
/* The average's mark: the dashed line it is drawn as in the chart. */
.rm-figures [data-figure="avg"] dt::before { content: ""; display: inline-block; width: 12px; margin-right: 6px;
  vertical-align: middle; border-top: 1px dashed rgb(255 255 255 / .7); }
.rm-histogram { display: grid; place-items: center; min-height: 110px; }
.rm-histogram .rm-bar { fill: #e9eef6; fill-opacity: .92; }
.rm-histogram .rm-bar[data-hover="true"] { fill: #ffffff; fill-opacity: 1; }
.rm-histogram .rm-band-label { font: italic 700 12px var(--ridrs-font-display); letter-spacing: .02em; }
.rm-histogram .rm-average { stroke: rgb(255 255 255 / .55); stroke-width: 1; stroke-dasharray: 3 3; }
.rm-histogram .rm-baseline { stroke: rgb(255 255 255 / .18); }
.rm-histogram .rm-axis-unit { fill: var(--ridrs-text-muted); }

.rm-legend { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: -2px 0 0; padding: 0; list-style: none;
  color: var(--ridrs-text-muted); font-size: 13px; }
.rm-legend li { display: inline-flex; align-items: center; gap: 8px; }
.rm-key { width: 22px; height: 0; border-top: 3px solid var(--key); border-radius: 2px; }
.rm-key[data-dashed] { border-top-style: dashed; border-top-width: 2px; }
.rm-chart { position: relative; flex: 1; min-height: 120px; }
.rm-chart svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.rm-chart text { fill: var(--ridrs-text-muted); font: 500 11px var(--ridrs-font-text); font-variant-numeric: tabular-nums; }
.rm-chart .rm-bpm-axis text { fill: #ff6f91; }
.rm-tip { position: absolute; z-index: 1; padding: 6px 10px; border: var(--rm-edge); border-radius: var(--ridrs-radius-sm);
  background: #0d1626; font-size: 12px; white-space: nowrap; pointer-events: none; transform: translateX(-50%); }
.rm-tip b { display: block; margin-bottom: 2px; color: var(--ridrs-text-muted); font-weight: 500; }

.rm-stats { display: flex; flex-direction: column; margin: 0; }
.rm-stats > div { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 7px 0;
  border-bottom: 1px solid var(--ridrs-line); }
.rm-stats dt { color: var(--ridrs-text-muted); font: 500 13px var(--ridrs-font-text); text-transform: uppercase;
  letter-spacing: .04em; }
.rm-stats dd { margin: 0; font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }

/* The choice of a workout or a route, in place of the dashboard: the briefing's list (ui-selection,
   ADR 0130), its head and rows, Cancel and Confirm beneath, in the same frame. */
.rm-select { --br-x: 0px; display: grid; grid-template-rows: minmax(0, 1fr) auto; gap: var(--rm-gap); min-height: 0; }
.rm-select .br-select { padding-top: 0; }

@media (max-width: 1100px) {
  /* Stacked: everything at its own height, the dialog scrolls. */
  .rm { grid-template-rows: auto; align-self: start; height: auto; min-height: 100%; overflow: visible; }
  .rm-body, .rm-analysis, .rm-analysis-row.rm-zones, .rm-analysis-row.rm-perf {
    grid-template-columns: minmax(0, 1fr); grid-template-rows: auto; min-height: auto; }
  .rm-controls { min-height: auto; overflow: visible; }
  .rm-finish-area { margin-top: 4px; }
  .rm-panel { min-height: auto; }
  .rm-chart { flex: none; height: 220px; }
  .rm-strip { grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: 10px; }
  .rm-strip > div:nth-child(4) { border-left: 0; }
  /* The choice keeps its frame: the list scrolls, Cancel and Confirm stay in view. */
  .rm:has(> .rm-select) { grid-template-rows: auto auto minmax(0, 1fr); height: 100%; overflow: hidden; }
}
`;
