// SPDX-License-Identifier: AGPL-3.0-or-later

/* The Me page (ADR 0132, 0142). */
export const CSS = `
/* The Me performance profile (ADR 0132): Kinetic dark studio, angular navy panels, volt highlights.
   Class names avoid endings Kinetic restyles unintentionally (-title, -name, -label). */
.me-page { position: relative; isolation: isolate; container: me-page / inline-size; gap: 22px;
  min-height: 100%; padding: 30px 36px 34px 40px;
  background:
    linear-gradient(115deg, transparent 0 58%, rgb(150 185 235 / .038) 58% 64%, transparent 64% 69%,
      rgb(150 185 235 / .025) 69% 73%, transparent 73%),
    radial-gradient(65% 55% at 88% 8%, rgb(0 240 255 / .08), transparent 70%),
    linear-gradient(160deg, #0e1728 0%, #07090e 72%) #080c15; }
.me-page::before { content: ""; position: absolute; top: 28px; left: 0; width: 3px; height: 92px;
  border-radius: 0 2px 2px 0; background: var(--ridrs-accent); box-shadow: 0 0 14px rgb(204 255 0 / .5); }
[data-breakpoint="compact"] .me-page { padding: 18px 16px 24px 20px; gap: 18px; }

.me-svg-icon { flex: none; width: 18px; height: 18px; display: block; }

.me-head { position: relative; display: flex; align-items: center; justify-content: space-between;
  flex-wrap: wrap; gap: 10px 20px;
  padding: 0 16px 14px 0; border-bottom: 1px solid rgb(255 255 255 / .08); }
.me-head-text { display: flex; flex-direction: column; gap: 6px; flex: 1 1 260px; min-width: 0; }
.me-head::after { content: ""; position: absolute; left: 0; bottom: -1px; width: 48px; height: 2px;
  background: var(--ridrs-accent); }
.me-head-top { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.me-head h1 { margin: 0; font-size: 40px; line-height: 1; letter-spacing: .02em; }
/* The overview's top (ADR 0142): the title row and the performance values on one picture, as the
   drivetrain editor has it; it reaches the dialog's edges and fades out above the zones. */
.me-top { --me-top-pad-top: 30px; --me-top-pad-right: 36px;
  position: relative; display: flex; flex-direction: column; gap: 18px; min-width: 0;
  margin: calc(-1 * var(--me-top-pad-top)) calc(-1 * var(--me-top-pad-right)) 0 -40px;
  padding: var(--me-top-pad-top) var(--me-top-pad-right) 14px 40px; }
[data-breakpoint="compact"] .me-top { --me-top-pad-top: 18px; --me-top-pad-right: 16px; margin-left: -20px; padding-left: 20px; }
.me-top-backdrop { position: absolute; inset: 0; z-index: -1; overflow: hidden; pointer-events: none;
  background: linear-gradient(160deg, #14213a, #0a111e);
  -webkit-mask: linear-gradient(to bottom, #000 70%, transparent); mask: linear-gradient(to bottom, #000 70%, transparent); }
.me-top-backdrop::before { content: ""; position: absolute; inset: 0;
  background: var(--me-top-picture) 60% 38% / cover no-repeat; }
/* Dark on the left behind the title, the meter open on the right. */
.me-top-backdrop::after { content: ""; position: absolute; inset: 0;
  background: linear-gradient(90deg, rgb(7 10 18 / .82) 0%, rgb(7 10 18 / .45) 34%, rgb(7 10 18 / 0) 62%); }
.me-head-overview { padding-bottom: 0; border-bottom: 0; }
/* The data source keeps clear of the dialog's close button (16 px from the dialog's top and right
   edges, 40 px wide) at every width: it ends 8 px left of it and shares its top, measured from the
   dialog's edges as the button is, not from the page's padding. */
.me-head-overview { padding-right: calc(16px + 40px + 8px - var(--me-top-pad-right)); }
.me-head.me-head-overview > .me-head-actions { margin-top: calc(16px - var(--me-top-pad-top)); }
@container me-page (max-width: 620px) { .me-head.me-head-overview > .me-head-actions { margin-top: 0; } }
.me-head-overview::after { display: none; }
.me-intro { margin: 0; color: var(--ridrs-text-muted); font-size: 15px; }
[data-breakpoint="compact"] .me-head h1 { font-size: 30px; }

/* The athlete data source, beside the title (ADR 0140): secondary to it, part of the header. */
.me-source { display: inline-flex; align-items: center; gap: 10px; flex: 0 1 auto; min-width: 0;
  margin-left: auto; color: var(--ridrs-text-muted); font: 500 13px/1.2 var(--ridrs-font-text); }
/* The header's actions: Edit, then the data source, both ovals as high as the dialog's close button,
   flush with its top, the source 8 px to its left. */
.me-head-actions { display: flex; align-items: center; gap: 8px; align-self: start; flex: 0 1 auto; min-width: 0;
  margin-left: auto; }
@container me-page (max-width: 620px) { .me-head-actions { margin-left: 0; } }
.me-head-actions > .me-source { height: 40px; margin-left: 0; padding: 0 16px;
  border: 0; border-radius: 999px; background: linear-gradient(160deg, #15233b, #0d1626);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / .12); }
/* The one Edit of Me (ADR 0142): a small oval with a pencil, quiet until pointed at. */
.me-head-edit { display: inline-flex; align-items: center; gap: 8px; flex: none; height: 40px; padding: 0 16px 0 13px;
  border: 0; border-radius: 999px; background: linear-gradient(160deg, #15233b, #0d1626);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / .12); color: var(--ridrs-text);
  font: 600 13px/1 var(--ridrs-font-text); letter-spacing: .02em; cursor: pointer;
  transition: background var(--ridrs-ease), box-shadow var(--ridrs-ease), color var(--ridrs-ease); }
.me-head-edit .me-svg-icon { width: 16px; height: 16px; color: var(--ridrs-accent); }
.me-head-edit:hover { background: linear-gradient(160deg, #1a2c4a, #101c31); box-shadow: inset 0 0 0 1px rgb(204 255 0 / .45); }
.me-head-edit:focus-visible { outline: 0; box-shadow: inset 0 0 0 2px var(--ridrs-accent); }
/* The whole oval is the way to Data & connections; the cog at its end is only a sign. The focus
   ring is drawn inside, as WebKit clips outlines of composited elements. */
button.me-source { padding-right: 8px; cursor: pointer; transition: background var(--ridrs-ease), box-shadow var(--ridrs-ease); }
button.me-source:hover { background: linear-gradient(160deg, #1a2c4a, #101c31);
  box-shadow: inset 0 0 0 1px rgb(0 240 255 / .35); }
button.me-source:hover .me-source-cog { color: var(--ridrs-info); }
button.me-source:focus-visible { outline: 0;
  box-shadow: inset 0 0 0 2px var(--ridrs-focus, var(--ridrs-accent)); }
.me-source-text { display: inline-flex; align-items: center; gap: 12px; min-width: 0; white-space: nowrap; }
.me-source-provider { overflow: hidden; text-overflow: ellipsis; color: var(--ridrs-text); font-weight: 600; }
.me-source-state { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.me-source-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: rgb(176 189 209 / .45); }
.me-source-state[data-tone="ok"] .me-source-dot { background: var(--ridrs-ok); box-shadow: 0 0 8px rgb(61 220 132 / .6); }
.me-source-state[data-tone="local"] .me-source-dot { background: var(--ridrs-info); box-shadow: 0 0 8px rgb(0 240 255 / .45); }
.me-source-state[data-tone="warn"] { color: var(--ridrs-warn); }
.me-source-state[data-tone="warn"] .me-source-dot { background: var(--ridrs-warn); }
.me-source-cog { display: inline-grid; place-items: center; flex: none; width: 24px; height: 24px;
  color: var(--ridrs-text-muted); transition: color var(--ridrs-ease); }
.me-source-cog .me-svg-icon { width: 17px; height: 17px; }

/* Read by screen readers, not shown. */
.me-visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* The overview (ADR 0142): read only, three numbered sections. */
.me-sec-index { font: 600 12px var(--ridrs-font-mono); color: var(--ridrs-accent); letter-spacing: .12em; }
.me-panel-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.me-panel-head .me-card-heading { gap: 12px; }
.me-panel-head h2 { margin: 0; font-size: 18px; letter-spacing: .04em; text-transform: uppercase; }
/* The performance values (ADR 0142): one translucent row without a heading, as the drivetrain
   editor's panels: the FTP large, W/kg in volt beside it, the rest quieter, Edit at its end. */
.me-perf { display: flex; align-items: stretch; flex-wrap: wrap; row-gap: 14px; padding: 14px 20px 14px 24px;
  border-radius: var(--ridrs-radius); background: linear-gradient(160deg, rgb(21 35 59 / .62), rgb(10 16 28 / .62));
  box-shadow: inset 0 0 0 1px rgb(150 180 230 / .16);
  -webkit-backdrop-filter: blur(12px) saturate(1.1); backdrop-filter: blur(12px) saturate(1.1); }
.me-perf > * { display: flex; flex-direction: column; justify-content: center; min-width: 0; }
.me-perf > * + * { margin-left: clamp(14px, 2.2cqw, 28px); padding-left: clamp(14px, 2.2cqw, 28px);
  border-left: 1px solid rgb(255 255 255 / .1); }
.me-hero { display: inline-flex; align-items: baseline; gap: 6px; font: 600 54px/1 var(--ridrs-font-display);
  font-style: italic; color: var(--ridrs-text); font-variant-numeric: tabular-nums; letter-spacing: -.01em; white-space: nowrap; }
.me-perf .me-hero { font-size: 48px; }
.me-hero-unit { font-size: 22px; color: var(--ridrs-accent); font-weight: 500; }
.me-hero[data-tone="accent"] { color: var(--ridrs-accent); }
.me-perf-key { display: block; margin-bottom: 8px; font: 500 11px/1.2 var(--ridrs-font-mono); color: var(--ridrs-text-muted);
  letter-spacing: .1em; text-transform: uppercase; }
.me-perf-item .me-perf-key { margin-bottom: 6px; }
.me-perf-val { font: 600 18px/1.25 var(--ridrs-font-text); color: var(--ridrs-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.me-perf-val[data-missing] { color: var(--ridrs-text-muted); }
/* W/kg: volt on a faint volt tint, a step smaller than the FTP. */
.me-wkg { display: inline-flex; align-items: baseline; align-self: flex-start; gap: 5px; padding: 5px 12px 6px;
  border-radius: var(--ridrs-radius-sm); background: rgb(204 255 0 / .07); box-shadow: inset 0 0 0 1px rgb(204 255 0 / .22);
  color: var(--ridrs-accent); font: italic 600 30px/1 var(--ridrs-font-display); font-variant-numeric: tabular-nums; white-space: nowrap; }
.me-wkg-unit { font-size: 14px; font-weight: 500; }
.me-wkg[data-missing] { background: none; box-shadow: none; padding-inline: 0; color: var(--ridrs-text-muted); }
.me-chip { display: inline-flex; align-items: center; min-height: 22px; padding: 0 9px; border-radius: 999px;
  font: 600 11px var(--ridrs-font-mono); letter-spacing: .06em; text-transform: uppercase; white-space: nowrap;
  background: rgb(0 240 255 / .1); color: var(--ridrs-info); box-shadow: inset 0 0 0 1px rgb(0 240 255 / .25); }
.me-chip[data-status="original"] { background: rgb(204 255 0 / .1); color: var(--ridrs-accent); box-shadow: inset 0 0 0 1px rgb(204 255 0 / .28); }
.me-chip[data-status="custom"] { background: rgb(255 255 255 / .06); color: var(--ridrs-text); box-shadow: inset 0 0 0 1px rgb(255 255 255 / .16); }
.me-chip[data-tone="muted"] { background: transparent; color: var(--ridrs-text-muted); box-shadow: inset 0 0 0 1px rgb(150 180 230 / .2); }
.me-prompt { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; margin: 0;
  padding: 12px 14px; border-radius: var(--ridrs-radius-sm); background: rgb(255 176 32 / .07);
  box-shadow: inset 0 0 0 1px rgb(255 176 32 / .25); color: var(--ridrs-text); font-size: 13.5px; line-height: 1.4; }
.me-prompt p { margin: 0; flex: 1 1 260px; }
.me-note { margin: 0; color: var(--ridrs-text-muted); font-size: 12.5px; line-height: 1.45; }
.me-warn-note { margin: 0; color: var(--ridrs-warn); font-size: 13px; }

/* Buttons as in the garage: quiet outlined pills; Save changes is filled volt, the one primary action. */
.me-button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 40px;
  padding: 0 18px; border: 0; border-radius: var(--ridrs-radius-pill, 999px); box-shadow: var(--ridrs-edge);
  background: #141d2e; color: var(--ridrs-text); font: 600 14px var(--ridrs-font-text); cursor: pointer; white-space: nowrap;
  transition: background var(--ridrs-ease), box-shadow var(--ridrs-ease), color var(--ridrs-ease); }
.me-button:not(:disabled):hover { box-shadow: var(--ridrs-edge), inset 0 0 0 1px rgb(204 255 0 / .4); color: var(--ridrs-accent); }
.me-button:focus-visible { outline: 2px solid var(--ridrs-focus, var(--ridrs-accent)); outline-offset: 2px; }
.me-button:disabled { opacity: .4; cursor: default; }
.me-button.me-primary { background: var(--ridrs-accent); color: var(--ridrs-accent-text); box-shadow: 0 0 18px rgb(204 255 0 / .3); }
.me-button.me-primary:not(:disabled):hover { color: var(--ridrs-accent-text); box-shadow: 0 0 24px rgb(204 255 0 / .45); }
.me-button.me-small { min-height: 34px; padding: 0 14px; font-size: 13px; }
.me-button .me-svg-icon { width: 16px; height: 16px; }

.me-foot { position: sticky; bottom: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center;
  gap: 10px 12px; margin: auto -36px -34px -40px; padding: 16px 36px 20px 40px;
  border-top: 1px solid rgb(150 180 230 / .14); background: linear-gradient(to bottom, rgb(9 13 23 / .92), #070a12); }
.me-foot .me-foot-spacer { flex: 1; }
.me-foot[data-dirty] { border-top-color: rgb(204 255 0 / .35); }
.me-foot-note { display: inline-flex; align-items: center; gap: 8px; color: var(--ridrs-text-muted); font-size: 13px; }
.me-foot-note::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--ridrs-accent);
  box-shadow: 0 0 8px rgb(204 255 0 / .5); }
[data-breakpoint="compact"] .me-foot { margin: auto -16px -24px -20px; padding: 12px 16px 16px 20px; }

.me-zone-table { display: flex; flex-direction: column; margin: 0 -8px; }
.me-zone, .me-zone-head { --cols: 70px minmax(110px, 1fr) minmax(96px, auto) 108px 60px;
  display: grid; grid-template-columns: var(--cols); align-items: center; gap: 8px;
  min-height: 44px; padding: 3px 8px; border-radius: var(--ridrs-radius-sm);
  box-shadow: inset 0 -1px 0 rgb(255 255 255 / .06); transition: background 90ms ease-out; }
.me-zone-table[data-columns="overview"] .me-zone { --cols: 56px minmax(110px, 1fr) auto; min-height: 34px; padding-block: 1px; }
.me-zone-table[data-columns="overview"] .me-zone-plain { color: var(--ridrs-text); }
.me-zone-table[data-columns="overview"] .me-zone-unconfigured .me-zone-plain { color: var(--ridrs-text-muted); }
.me-zone[data-active] { background: color-mix(in srgb, var(--zone-color) 12%, transparent); }
.me-zone-head { min-height: 30px; box-shadow: inset 0 -1px 0 rgb(150 180 230 / .16);
  font: 600 10.5px var(--ridrs-font-mono); color: var(--ridrs-text-muted); letter-spacing: .1em; text-transform: uppercase; }
.me-zone-col-range, .me-zone-col-end, .me-zone-col-share { text-align: right; justify-self: end; }
.me-zone-col-zone { display: inline-flex; align-items: center; gap: 9px; }
.me-zone-swatch { flex: none; width: 10px; height: 10px; border-radius: 3px; background: var(--zone-color);
  box-shadow: 0 0 8px color-mix(in srgb, var(--zone-color) 60%, transparent); }
.me-zone-number { font: 700 13px var(--ridrs-font-mono); color: var(--ridrs-text); letter-spacing: .02em; }
.me-zone-plain { color: var(--ridrs-text-muted); font-size: 14px; }
.me-zone-range { font: 500 13px var(--ridrs-font-mono); color: var(--ridrs-text-muted); white-space: nowrap;
  font-variant-numeric: tabular-nums; }
.me-zone-unconfigured { opacity: .7; }
.me-zone-unconfigured .me-zone-swatch { background: transparent; box-shadow: inset 0 0 0 1.5px rgb(176 189 209 / .5); }

/* The ride's dial (ADR 0142): the HUD's own gauge, drawn by its plugin; its needle points into the zone the rider is at. */
.me-ride-gauge { display: flex; justify-content: center; min-height: 0; }
.me-ride-gauge[data-available="false"] { display: none; }
.me-ride-gauge > div { width: 230px; }
.me-ride-zone { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-height: 52px; padding: 10px 12px;
  border-radius: var(--ridrs-radius-sm); background: rgb(6 10 18 / .4); box-shadow: inset 0 0 0 1px rgb(150 180 230 / .1);
  font-size: 13.5px; }
.me-ride-zone strong { font: 700 13px var(--ridrs-font-mono); }
.me-ride-zone .me-zone-range { flex-basis: 100%; }
.me-ride-zone .me-note { font-size: 12px; }

/* The overview's sections (ADR 0142), as the garage has them: a heading after a volt slash, no box. */
.me-page:not(.me-editor) { gap: 14px; }
.me-section { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.me-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.me-section-head h2 { margin: 0; font-size: 20px; letter-spacing: .02em; }
.me-section-head h2::before { content: "/"; margin-right: 10px; color: var(--ridrs-accent); }
/* A zone section (ADR 0142): the ride's dial and the zones as a compact table; both sections share
   these columns, so dials and tables line up. A thin line parts the sections. */
.me-section + .me-section { padding-top: 12px; border-top: 1px solid rgb(255 255 255 / .07); }
.me-zone-overview { display: grid; grid-template-columns: 236px minmax(0, 1fr); column-gap: 28px;
  align-items: center; }
.me-zone-overview .me-ride-gauge > div { width: 228px; }
.me-zone-overview-table { min-width: 0; padding-left: 28px; border-left: 1px solid rgb(255 255 255 / .08); }
.me-zone-table[data-columns="overview"] :is(.me-zone, .me-zone-head) { --cols: 60px minmax(110px, 1fr) auto;
  border-radius: 0; }
.me-zone-table[data-columns="overview"] .me-zone { min-height: 30px; padding-block: 0; }
.me-zone-table[data-columns="overview"] .me-zone-head { min-height: 24px; }
.me-zone-table[data-columns="overview"] .me-zone[data-active] { background: color-mix(in srgb, var(--zone-color) 12%, transparent); }
@container me-page (max-width: 760px) {
  .me-zone-overview { grid-template-columns: minmax(0, 1fr); row-gap: 16px; }
  .me-zone-overview-table { padding-left: 0; border-left: 0; }
}

/* The zone model list (ADR 0142): a quiet pill like the buttons, a native select inside. */
.me-model-select { position: relative; display: inline-flex; min-width: 0; }
.me-model-select select { min-height: 36px; max-width: 100%; padding: 0 36px 0 14px; border: 0;
  border-radius: var(--ridrs-radius-pill, 999px); box-shadow: var(--ridrs-edge); background: #141d2e;
  color: var(--ridrs-text); font: 600 13px var(--ridrs-font-text); cursor: pointer;
  appearance: none; -webkit-appearance: none; transition: box-shadow var(--ridrs-ease), color var(--ridrs-ease); }
.me-model-select select:not(:disabled):hover { box-shadow: var(--ridrs-edge), inset 0 0 0 1px rgb(204 255 0 / .4); }
.me-model-select select:focus-visible { outline: 2px solid var(--ridrs-focus, var(--ridrs-accent)); outline-offset: 2px; }
.me-model-select select:disabled { opacity: .4; cursor: default; }
.me-model-select option { background: #0f192c; color: var(--ridrs-text); }
.me-model-select-chevron { position: absolute; right: 14px; top: 50%; width: 7px; height: 7px; margin-top: -5px;
  border-right: 1.8px solid var(--ridrs-text-muted); border-bottom: 1.8px solid var(--ridrs-text-muted);
  transform: rotate(45deg); pointer-events: none; }

/* The editor (ADR 0142): one compact page of plain fields and tables, its actions in a bar at its
   foot, as in the garage. No panels, no special controls. */
.me-editor { gap: 16px; }
.me-editor::before { height: 40px; }
.me-editor-body { display: flex; flex-direction: column; gap: 16px; }
.me-ed-head { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; min-height: 40px;
  padding-right: 48px; }
.me-ed-head h1 { margin: 0; font-size: 26px; line-height: 1; letter-spacing: .02em; }
.me-ed-head .me-button { padding: 0 14px 0 10px; }
.me-ed-hint { margin: 0; color: var(--ridrs-text-muted); font-size: 12.5px; line-height: 1.45; }
.me-ed-link { padding: 0; border: 0; background: none; color: var(--ridrs-info); font: inherit; font-weight: 600;
  text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.me-ed-link:focus-visible { outline: 2px solid var(--ridrs-focus, var(--ridrs-accent)); outline-offset: 2px; }
.me-ed-sections { display: flex; flex-direction: column; gap: 22px; }
.me-ed-section { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.me-ed-section-head { display: flex; align-items: center; gap: 10px; min-height: 24px; }
.me-ed-h { margin: 0; font-size: 15px; letter-spacing: .08em; text-transform: uppercase; }
.me-ed-h::before { content: "/"; margin-right: 8px; color: var(--ridrs-accent); }

/* The performance values: one row of labelled fields, W/kg read only at its end. */
.me-ed-values { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
@container me-page (max-width: 640px) { .me-ed-values { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.me-ed-value { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.me-ed-label { font: 500 11px/1.2 var(--ridrs-font-mono); color: var(--ridrs-text-muted); letter-spacing: .1em;
  text-transform: uppercase; }
.me-ed-wkg output { display: flex; align-items: center; min-height: 36px; color: var(--ridrs-accent);
  font: 600 16px var(--ridrs-font-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
.me-ed-impacts { margin: 0; padding: 0 0 0 16px; color: var(--ridrs-text-muted); font-size: 12.5px; line-height: 1.5; }

/* A number with its unit: a plain field, the unit muted inside its right edge. */
.me-num { position: relative; display: flex; align-items: center; min-width: 0; }
.me-num-field { width: 100%; min-width: 0; height: 36px; margin: 0; padding: 0 44px 0 10px; border: 0;
  border-radius: var(--ridrs-radius-sm); background: rgb(7 11 20 / .7); box-shadow: inset 0 0 0 1px rgb(150 180 230 / .18);
  color: var(--ridrs-text); font: 600 15px var(--ridrs-font-mono); font-variant-numeric: tabular-nums; }
.me-num-field:focus { outline: none; box-shadow: inset 0 0 0 1px var(--ridrs-accent); }
.me-num-field:disabled { background: transparent; box-shadow: inset 0 0 0 1px rgb(150 180 230 / .08);
  color: var(--ridrs-text-muted); -webkit-text-fill-color: var(--ridrs-text-muted); }
.me-num-unit { position: absolute; right: 10px; font: 500 11px var(--ridrs-font-mono); color: var(--ridrs-text-muted);
  pointer-events: none; }
.me-num-small .me-num-field { height: 28px; padding: 0 28px 0 4px; font-size: 13px; text-align: right; }
.me-num-small .me-num-unit { right: 6px; font-size: 10px; }
.me-num-share .me-num-field { padding-right: 18px; color: var(--ridrs-info); }

/* The zones: power and heart rate side by side where they fit, each a plain table. */
.me-ed-zone-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px 24px; align-items: start; }
@container me-page (max-width: 740px) { .me-ed-zone-columns { grid-template-columns: minmax(0, 1fr); } }
.me-ed-model { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; }
.me-ed-model .me-model-select select { min-height: 32px; font-size: 13px; }
.me-ed-model-meta { color: var(--ridrs-text-muted); font-size: 12.5px; white-space: nowrap; }
.me-ed-zones { display: flex; flex-direction: column; }
.me-ed-zone { --cols: 34px minmax(0, 1fr) auto; display: grid; grid-template-columns: var(--cols); align-items: center;
  gap: 5px; min-height: 34px; padding: 2px 0; border-radius: 0; box-shadow: inset 0 -1px 0 rgb(255 255 255 / .06); }
.me-ed-zones[data-shares] .me-ed-zone { --cols: 34px minmax(0, 1fr) 132px 62px; }
.me-ed-range { display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px; }
.me-ed-range-from { white-space: nowrap; }
.me-ed-zone .me-ed-range .me-num { width: 70px; flex: none; }
.me-ed-count .me-num { width: 104px; }
.me-ed-count .me-num-field { height: 32px; padding-right: 50px; font-size: 13px; }
.me-ed-zone-head { min-height: 26px; box-shadow: inset 0 -1px 0 rgb(150 180 230 / .16);
  font: 600 10px var(--ridrs-font-mono); color: var(--ridrs-text-muted); letter-spacing: .04em; text-transform: uppercase;
  white-space: nowrap; }
.me-ed-num-col { justify-self: end; text-align: right; }
.me-ed-zone .me-num { width: 100%; }
.me-ed-zone .me-zone-range { font-size: 11px; letter-spacing: -.02em; }
.me-ed-zone-label { display: inline-flex; align-items: center; gap: 7px; font: 700 12px var(--ridrs-font-mono); }
.me-ed-text { width: 100%; min-width: 0; height: 28px; margin: 0; padding: 0 5px; text-overflow: ellipsis; border: 0; border-radius: var(--ridrs-radius-sm);
  background: transparent; box-shadow: inset 0 0 0 1px rgb(150 180 230 / .1); color: var(--ridrs-text);
  font: 500 13px var(--ridrs-font-text); }
.me-ed-text:focus { outline: none; background: rgb(7 11 20 / .7); box-shadow: inset 0 0 0 1px var(--ridrs-accent); }
.me-ed-text:disabled { box-shadow: none; color: var(--ridrs-text); -webkit-text-fill-color: var(--ridrs-text); }
.me-ed-plain { color: var(--ridrs-text-muted); font-size: 13px; }
.me-ed-open { font: 500 10.5px var(--ridrs-font-mono); color: var(--ridrs-text-muted); letter-spacing: .06em; text-transform: uppercase; }
.me-ed-zone.me-zone-unconfigured .me-ed-open { grid-column: 3 / -1; justify-self: end; }
.me-ed-zone-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.me-ed-zone-actions .me-button.me-small { min-height: 30px; padding: 0 12px; font-size: 12.5px; }
`;
