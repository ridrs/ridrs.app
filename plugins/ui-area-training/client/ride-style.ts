// SPDX-License-Identifier: AGPL-3.0-or-later

export const RIDE_CSS = `
.rh.pv-page { gap: var(--ridrs-gap); font-variant-numeric: tabular-nums; --label: 174px; }
.rh-head, .rh h2 { display:flex; align-items:center; gap:var(--ridrs-space-3); flex-wrap:wrap; }
.rh-title { flex:1 1 260px; overflow-wrap:anywhere; }
.rh h1, .rh h2 { margin:0; font:600 var(--ridrs-size-title)/1.2 var(--ridrs-font-display); }
.rh h1 { font-size:var(--ridrs-size-value); }
.rh h2 { margin-bottom:var(--ridrs-space-3); }
.rh h2 small { margin-left:auto; }

.rh small { color:var(--ridrs-text-muted); font:400 var(--ridrs-size-small) var(--ridrs-font-text); }
.rh-label, .rh-stats span { display:block; font:500 var(--ridrs-size-label) var(--ridrs-font-mono); letter-spacing:.08em; text-transform:uppercase; color:var(--ridrs-text-muted); }
.rh-title .rh-label { color:var(--ridrs-info); margin-bottom:4px; }
.rh-head { position:relative; isolation:isolate; }
.rh-head::before { content:""; position:absolute; inset:-23px 0 -16px; pointer-events:none; z-index:-1;
 background:linear-gradient(120deg,transparent 35%,rgb(95 145 206 / .05) 35% 43%,rgb(95 145 206 / .13) 43% 50%,rgb(95 145 206 / .08) 50% 57%,transparent 57%); }
.rh h2::before { content:""; display:block; width:3px; height:15px; background:var(--ridrs-accent); transform:skew(-32deg); margin-left:4px; }
.rh-stats, .rh-panel { background:linear-gradient(130deg,var(--ridrs-surface-raised),var(--ridrs-surface)); box-shadow:var(--ridrs-edge); border-radius:var(--ridrs-radius-lg); padding:var(--ridrs-space-4) var(--ridrs-space-5); min-width:0; }
.rh-stats { display:grid; grid-template-columns:repeat(auto-fit,minmax(138px,1fr)); gap:var(--ridrs-gap); background:linear-gradient(156deg,var(--ridrs-card-top),var(--ridrs-surface)); }
.rh-stats > div { display:flex; align-items:center; gap:var(--ridrs-space-3); }
.rh-stats .pv-glyph { width:21px; height:21px; flex:none; }
.rh-stats > div:not(:first-child) { padding-left:var(--ridrs-gap); border-left:1px solid var(--ridrs-line); }
.rh-stats strong, .rh-reading strong { font:600 var(--ridrs-size-value)/1.3 var(--ridrs-font-display); }
.rh-overview { display:grid; grid-template-columns:minmax(0,44fr) minmax(0,56fr); gap:var(--ridrs-gap); }
.rh-map { position:relative; isolation:isolate; overflow:hidden; min-height:clamp(170px,20vh,260px); border-radius:var(--ridrs-radius-lg);
 background:linear-gradient(90deg, var(--ridrs-line) 1px, transparent 1px) center / 44px 44px,
 linear-gradient(var(--ridrs-line) 1px, transparent 1px) center / 44px 44px, var(--ridrs-card-quiet); }
.rh-map::after { content:""; position:absolute; inset:0; pointer-events:none; border-radius:inherit; box-shadow:var(--ridrs-edge); }
.rh-tiles { filter:contrast(1.44) saturate(1.2); }
.rh-tiles, .rh-tiles .maplibregl-canvas-container, .rh-tiles canvas, .rh-map > svg { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; }
.rh-map-title, .rh-map .pv-icon, .rh-credit { display:flex; position:absolute; background:rgb(7 9 14 / .86); color:var(--ridrs-text); align-items:center; }
.rh-map-title, .rh-map .pv-icon { top:var(--ridrs-space-2); height:var(--ridrs-control); box-shadow:var(--ridrs-edge); border-radius:var(--ridrs-radius-sm); }
.rh-map-title { left:10px; max-width:min(200px,100% - 78px); gap:var(--ridrs-space-2); padding:0 var(--ridrs-space-3); font:600 var(--ridrs-size-body) var(--ridrs-font-display); }
.rh-map-title span { white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
.rh-map-title i { color:var(--ridrs-accent); width:18px; height:18px; flex:none; }
.rh-map .pv-icon { right:var(--ridrs-space-2); }
.rh-map .pv-icon:hover { color:var(--ridrs-accent); }
.rh-credit { bottom:0; right:0; font:var(--ridrs-size-label) var(--ridrs-font-text); padding:2px 10px; z-index:1; }
.rh-overview:has([data-expanded=true]) { grid-template-columns:minmax(0,1fr); }
.rh-map[data-expanded=true] { min-height:clamp(320px,47vh,640px); }
@media(min-width:961px) {
  .rh-overview:has([data-expanded=false]) .rh-stats { grid-template-columns:repeat(3,minmax(0,1fr)); gap:0; padding-block:var(--ridrs-space-2); }
  .rh-overview:has([data-expanded=false]) .rh-stats > div:nth-child(3n+1) { border-left:0; padding-left:0; }
  .rh-overview:has([data-expanded=false]) .rh-stats > div:nth-child(n+4) { border-top:1px solid var(--ridrs-line); }
}
@media(min-width:961px) and (max-width:1290px) {
  .rh-overview { grid-template-columns:1fr 1.1fr; }
  .rh-overview .rh-stats .pv-glyph { display:none; }
}
@media(max-width:960px) {
  .rh-overview { grid-template-columns:minmax(0,1fr); }
  .rh-overview .rh-stats { grid-template-columns:repeat(3,minmax(0,1fr)); }
  .rh-overview .rh-stats > div:nth-child(4) { border-left:0; padding-left:0; }
  .rh-map { min-height:210px; }
}
@media(max-width:530px) {
  .rh-overview .rh-stats { gap:var(--ridrs-space-2); font-size:var(--ridrs-size-label); }
  .rh-overview .rh-stats strong { font-size:var(--ridrs-size-title); }
  .rh-overview .rh-stats span { letter-spacing:0; }
}
.rh-body { display:grid; grid-template-columns:minmax(0,1fr) minmax(374px,31%); gap:var(--ridrs-gap); }
.rh-side, .rh-timeline, .rh-tracks { display:flex; flex-direction:column; }
.rh-side { gap:var(--ridrs-gap); min-width:0; }
.rh-panel h2 { min-height:28px; }
.rh-tracks { position:relative; flex:1; }
.rh-track { display:grid; grid-template-columns:var(--label) minmax(0,1fr); flex:1; border-top:1px solid var(--ridrs-line); min-height:98px; }
.rh-track:first-child { flex:1.55; }
.rh-reading { align-self:center; font-size:var(--ridrs-size-small); }
.rh-reading span { display:block; color:var(--ridrs-text-muted); }
.rh-graph { position:relative; display:grid; place-items:center; background:linear-gradient(to right, var(--ridrs-line) 1px, transparent 1px) 0 0/25% 100%; }
.rh-graph svg { position:absolute; inset:9% 0; width:100%; height:82%; }
.rh-graph i { position:absolute; top:0; bottom:0; background:color-mix(in srgb,var(--ridrs-info) 12%,transparent); }
.rh-graph .rh-marker { width:1px; background:var(--ridrs-text); }
.rh-marker i { left:0; transform:translate(-50%,-50%); width:10px; height:10px; border-radius:50%;
 border:2px solid var(--ridrs-text); background:currentColor; box-shadow:0 0 0 2px var(--ridrs-bg); }
.rh-timestamp { position:absolute; top:0; transform:translate(-50%,-50%); background:var(--ridrs-bg); color:var(--ridrs-text);
 z-index:1; padding:3px 9px; border-radius:var(--ridrs-radius-pill); border:1px solid var(--ridrs-accent);
 font:500 var(--ridrs-size-small) var(--ridrs-font-mono); pointer-events:none; }
.rh-scale { position:absolute; right:calc(100% + 10px); top:6%; bottom:6%; display:flex; flex-direction:column;
 justify-content:space-between; text-align:right; font:var(--ridrs-size-label) var(--ridrs-font-mono); color:var(--ridrs-text-muted); }
.rh-scrub { position:absolute; inset:0 0 0 var(--label); width:calc(100% - var(--label)); height:100%; opacity:0; cursor:crosshair; margin:0; }
.rh-tracks:has(:focus-visible) { outline:var(--ridrs-focus-ring); }
.rh-axis { position:relative; height:24px; box-sizing:border-box; margin-left:var(--label); border-top:1px solid var(--ridrs-line); padding-top:10px; font:var(--ridrs-size-label) var(--ridrs-font-mono); color:var(--ridrs-text-muted); }
.rh-axis span { position:absolute; transform:translateX(-50%); }
.rh-axis span:first-child { transform:none; }
.rh-axis span:last-child { transform:translateX(-100%); }
.rh-goal::before { content:''; display:inline-block; width:28px; margin-right:8px; border-top:2px dashed; vertical-align:middle; }
.rh-row { display:grid; grid-template-columns: .5fr 1.4fr 1fr 1fr 1fr; text-align:right; width:100%; align-items:center; padding:7px 4px; border:0; border-top:1px solid var(--ridrs-line); }
.rh-row > :first-child { text-align:left; }
.rh-row:not(.rh-label) { font:var(--ridrs-size-small) var(--ridrs-font-mono); color:inherit; }
.rh button.rh-row { background:transparent; cursor:pointer; padding-inline:8px 4px; }
.rh button.rh-row:hover, .rh button.rh-row[aria-pressed=true] { background:var(--ridrs-card-glow); color:var(--ridrs-info); }
.rh button.rh-row[aria-pressed=true] { border-radius:var(--ridrs-radius-sm); background:color-mix(in srgb,var(--ridrs-accent) 11%,transparent); box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ridrs-accent) 48%,transparent); color:var(--ridrs-text); }
.rh button.rh-row:focus-visible { outline-offset:-3px; }
.rh-scroll { max-height:248px; overflow:auto; }
.rh-steps { flex:1; }
.rh-peaks .rh-row { grid-template-columns:.75fr 1fr .95fr 1.15fr; }
.rh-row[data-record] > :last-child { color:var(--ridrs-accent); }
.rh-meter { height:5px; background:var(--ridrs-line); border-radius:var(--ridrs-radius-pill); }
.rh-meter i { display:block; height:100%; background:var(--ridrs-info); border-radius:inherit; }
.rh-row[data-record] .rh-meter i { background:var(--ridrs-accent); }
@media(min-width:1101px) and (max-height:940px) {
  .rh.pv-page { gap:var(--ridrs-space-3); padding-block:var(--ridrs-space-3); }
  .rh-stats, .rh-panel { padding-block:var(--ridrs-space-3); }
  .rh-row { padding-block:6px; }
  .rh h2 { margin-bottom:var(--ridrs-space-2); }
  .rh-track { min-height:84px; }
  .rh-map { min-height:clamp(148px,100vh - 628px,192px); }
  .rh-overview + .rh-body .rh-panel { padding-block:var(--ridrs-space-2); }
  .rh-overview + .rh-body .rh-row { padding-block:4px; }
  .rh-overview + .rh-body .rh-track { min-height:74px; }
  .rh-overview + .rh-body .rh-scroll { max-height:196px; }
}
@media(max-width:1160px) {
  .rh-stats .pv-glyph { display:none; }
  .rh-stats { grid-template-columns:repeat(auto-fit,minmax(116px,1fr)); }
}
@media(max-width:1100px) {
  .rh-body { grid-template-columns:minmax(0,1fr); }
  .rh-side { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr)); }
}
@media(min-width:681px) and (max-width:1060px) {
  .rh-head { display:grid; grid-template-columns:auto 1fr auto auto auto; }
  .rh-head .pv-back-pill { grid-row:1; grid-column:1; }
  .rh-title { grid-row:1; grid-column:2 / 5; }
  .rh-head .pv-primary { grid-row:1; grid-column:5; }
  .rh-head .pv-button:nth-child(3) { grid-row:2; grid-column:3; }
  .rh-head .pv-button:nth-child(4) { grid-row:2; grid-column:4; }
  .rh-head .pv-button:nth-child(5) { grid-row:2; grid-column:5; }
}
@media(max-width:680px) {
  .rh.pv-page { --label:98px; }
  .rh-head { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--ridrs-space-2); }
  .rh-head .pv-back-pill { justify-self:start; }
  .rh-title { grid-row:2; grid-column:1 / -1; margin-block:var(--ridrs-space-1); }
  .rh-head .pv-primary { grid-row:1; grid-column:2; }
  .rh-head:has(.pv-primary) .pv-button:nth-child(3) { grid-column:1 / -1; }
  .rh-head .pv-button { font-size:var(--ridrs-size-small); padding-inline:var(--ridrs-space-2); }
  .rh-title .rh-label { letter-spacing:.03em; }
  .rh-scale { display:none; }
  .rh-row.rh-label { letter-spacing:0; }
  .rh-row { grid-template-columns: .35fr 1.4fr 1fr 1fr .8fr; }
  .rh-stats > div:not(:first-child) { padding:0; border:0; }
  .rh-panel, .rh-stats { padding:var(--ridrs-space-3); }
  .rh-reading, .rh-axis { font-size:var(--ridrs-size-label); }
  .rh-reading strong { font-size:var(--ridrs-size-title); }
  .rh-axis span:nth-child(even) { display:none; }
}
`;
