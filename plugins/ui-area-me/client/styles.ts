// SPDX-License-Identifier: AGPL-3.0-or-later

import { ZONE_SCALE_CSS } from './zone-scale.tsx';

/* The Me page (ADR 0132, 0142). */
export const CSS = `${ZONE_SCALE_CSS}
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
.me-head.me-head-overview > .me-source { margin-top: calc(16px - var(--me-top-pad-top)); }
@container me-page (max-width: 620px) { .me-head.me-head-overview > .me-source { margin-top: 0; } }
.me-head-overview::after { display: none; }
.me-intro { margin: 0; color: var(--ridrs-text-muted); font-size: 15px; }
[data-breakpoint="compact"] .me-head h1 { font-size: 30px; }

/* The athlete data source, beside the title (ADR 0140): secondary to it, part of the header. */
.me-source { display: inline-flex; align-items: center; gap: 10px; flex: 0 1 auto; min-width: 0;
  margin-left: auto; color: var(--ridrs-text-muted); font: 500 13px/1.2 var(--ridrs-font-text); }
/* An oval as high as the dialog's close button, flush with its top, 8 px to its left. */
.me-head > .me-source { align-self: start; height: 40px; margin-top: -14px; padding: 0 16px;
  border: 0; border-radius: 999px; background: linear-gradient(160deg, #15233b, #0d1626);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / .12); }
@container me-page (max-width: 620px) { .me-head > .me-source { margin-top: 0; margin-left: 0; } }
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

.me-panel { position: relative; display: flex; flex-direction: column; gap: 14px; padding: 18px 20px;
  border-radius: var(--ridrs-radius); box-shadow: var(--ridrs-edge);
  background:
    radial-gradient(120% 90% at 92% 0%, rgb(42 74 120 / .28), transparent 58%),
    linear-gradient(160deg, #15233c, #0c1424) #0f192c; }

.me-ftp-card { background:
    radial-gradient(75% 85% at 10% 0%, rgb(204 255 0 / .09), transparent 62%),
    radial-gradient(110% 85% at 95% 0%, rgb(42 74 120 / .32), transparent 58%),
    linear-gradient(160deg, #172742, #0c1424) #101b30; }

.me-card-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.me-card-heading { display: inline-flex; align-items: center; gap: 10px; min-width: 0; }
.me-card-heading h2, .me-card-heading h3 { margin: 0; font-size: 17px; letter-spacing: .03em; }
.me-icon-badge { display: inline-grid; place-items: center; flex: none; width: 32px; height: 32px;
  border-radius: var(--ridrs-radius-sm); background: rgb(0 240 255 / .09);
  box-shadow: inset 0 0 0 1px rgb(0 240 255 / .2); color: var(--ridrs-info); }
.me-icon-badge[data-tone="accent"] { background: rgb(204 255 0 / .11);
  box-shadow: inset 0 0 0 1px rgb(204 255 0 / .26); color: var(--ridrs-accent); }

/* Steppers (ADR 0141): a capsule with round minus and plus buttons; the value stays the profile's. */
.me-stepper { display: inline-flex; align-items: center; gap: 2px; min-width: 0; padding: 3px;
  border-radius: 999px; background: rgb(6 10 18 / .55);
  box-shadow: inset 0 0 0 1px rgb(150 180 230 / .14), inset 0 1px 2px rgb(0 0 0 / .35); }
.me-stepper output { min-width: 5.2ch; padding: 0 6px; text-align: center; }
.me-step-btn { display: inline-grid; place-items: center; flex: none; width: 32px; height: 32px; padding: 0;
  border: 0; border-radius: 50%; background: transparent; color: var(--ridrs-text-muted); cursor: pointer;
  transition: background var(--ridrs-ease), color var(--ridrs-ease), box-shadow var(--ridrs-ease),
    transform 90ms ease-out; }
.me-step-btn .me-svg-icon { width: 15px; height: 15px; stroke-width: 2.4; }
.me-step-btn:not(:disabled):hover { background: rgb(204 255 0 / .14); color: var(--ridrs-accent);
  box-shadow: 0 0 12px rgb(204 255 0 / .18); }
.me-step-btn:not(:disabled):active { transform: scale(.9); background: rgb(204 255 0 / .24); }
.me-step-btn:focus-visible { outline: 2px solid var(--ridrs-focus, var(--ridrs-accent)); outline-offset: 1px; }
.me-step-btn:disabled { opacity: .28; cursor: default; }
.me-stepper[data-disabled] { background: transparent; box-shadow: inset 0 0 0 1px rgb(150 180 230 / .07); }
/* The FTP: its large figure stands alone, the capsule of the two buttons beside it. */
.me-ftp-step { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
.me-ftp-step .me-stepper { padding: 4px; gap: 0; }
.me-ftp-step .me-step-btn { width: 38px; height: 38px; }
.me-ftp-step .me-step-btn .me-svg-icon { width: 17px; height: 17px; }
.me-step-divider { width: 1px; height: 20px; margin: 0 2px; background: rgb(150 180 230 / .16); }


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
.me-perf > .me-perf-edit { margin-left: auto; padding-left: 16px; border-left: 0; }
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
/* The three Edit buttons of the overview: the quiet button with a pencil, of one width, at one right edge. */
.me-edit { min-width: 248px; white-space: nowrap; }
@container me-page (max-width: 760px) {
  .me-perf > .me-perf-edit { flex-basis: 100%; align-items: flex-start; margin-left: 0; padding-left: 0; }
}
.me-model-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin: 0; color: var(--ridrs-text-muted);
  font-size: 13.5px; }
.me-model-line strong { color: var(--ridrs-text); font-weight: 600; }
.me-chip { display: inline-flex; align-items: center; min-height: 22px; padding: 0 9px; border-radius: 999px;
  font: 600 11px var(--ridrs-font-mono); letter-spacing: .06em; text-transform: uppercase; white-space: nowrap;
  background: rgb(0 240 255 / .1); color: var(--ridrs-info); box-shadow: inset 0 0 0 1px rgb(0 240 255 / .25); }
.me-chip[data-status="original"] { background: rgb(204 255 0 / .1); color: var(--ridrs-accent); box-shadow: inset 0 0 0 1px rgb(204 255 0 / .28); }
.me-chip[data-status="custom"] { background: rgb(255 255 255 / .06); color: var(--ridrs-text); box-shadow: inset 0 0 0 1px rgb(255 255 255 / .16); }
.me-chip[data-tone="muted"] { background: transparent; color: var(--ridrs-text-muted); box-shadow: inset 0 0 0 1px rgb(150 180 230 / .2); }
.me-dot-sep::before { content: "·"; margin-right: 12px; color: rgb(176 189 209 / .5); }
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

/* An editor (ADR 0142): a page of its own inside Me, its actions in a bar at its foot, as in the garage. */
.me-crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }
.me-crumbs .me-button { padding: 0 16px 0 12px; }
.me-eyebrow { margin: 0; color: var(--ridrs-text-muted); font: 500 12px var(--ridrs-font-mono); letter-spacing: .1em; text-transform: uppercase; }
.me-editor .me-head { padding-right: 0; }
.me-editor-body { display: flex; flex-direction: column; gap: 18px; }
.me-foot { position: sticky; bottom: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center;
  gap: 10px 12px; margin: auto -36px -34px -40px; padding: 16px 36px 20px 40px;
  border-top: 1px solid rgb(150 180 230 / .14); background: linear-gradient(to bottom, rgb(9 13 23 / .92), #070a12); }
.me-foot .me-foot-spacer { flex: 1; }
.me-foot[data-dirty] { border-top-color: rgb(204 255 0 / .35); }
.me-foot-note { display: inline-flex; align-items: center; gap: 8px; color: var(--ridrs-text-muted); font-size: 13px; }
.me-foot-note::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--ridrs-accent);
  box-shadow: 0 0 8px rgb(204 255 0 / .5); }
[data-breakpoint="compact"] .me-foot { margin: auto -16px -24px -20px; padding: 12px 16px 16px 20px; }

/* The performance editor: one row per value, its meaning beside it. */
.me-fields { display: flex; flex-direction: column; }
.me-field-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px 20px; padding: 12px 0;
  border-bottom: 1px solid rgb(255 255 255 / .06); }
.me-field-row:last-child { border-bottom: 0; }
.me-field-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.me-field-text strong { font-size: 15px; letter-spacing: .02em; }
.me-field-text span { color: var(--ridrs-text-muted); font-size: 12.5px; line-height: 1.4; }
.me-stepper output { font: 600 17px var(--ridrs-font-text); font-variant-numeric: tabular-nums; white-space: nowrap; min-width: 6.4ch; }
.me-perf-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; align-items: start; }
@container me-page (max-width: 760px) { .me-perf-grid { grid-template-columns: minmax(0, 1fr); } }
@container me-page (max-width: 460px) { .me-field-row { grid-template-columns: minmax(0, 1fr); } }
.me-impact { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
.me-impact li { position: relative; padding-left: 16px; color: var(--ridrs-text); font-size: 13.5px; line-height: 1.4; }
.me-impact li::before { content: ""; position: absolute; left: 0; top: .5em; width: 6px; height: 6px; border-radius: 50%;
  background: var(--ridrs-info); box-shadow: 0 0 8px rgb(0 240 255 / .5); }
.me-impact li[data-none]::before { background: rgb(176 189 209 / .45); box-shadow: none; }
.me-wkg-live { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 12px 14px;
  border-radius: var(--ridrs-radius-sm); background: rgb(204 255 0 / .06); box-shadow: inset 0 0 0 1px rgb(204 255 0 / .2); }
.me-wkg-live output { font: 600 26px var(--ridrs-font-display); font-style: italic; color: var(--ridrs-accent); }

/* The zone editors: the model on top, the scale, then the zones as a list. */
.me-model { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 10px 20px; }
.me-model-title { margin: 0; font: 600 20px/1.2 var(--ridrs-font-display); letter-spacing: .01em; }
.me-model-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin: 6px 0 0;
  color: var(--ridrs-text-muted); font-size: 13px; }
@container me-page (max-width: 560px) { .me-model { grid-template-columns: minmax(0, 1fr); } }
/* The zone editor (ADR 0142): the zones as a table on the left, the ride's dial beside it. */
.me-zones-layout { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 18px; align-items: start; }
.me-ride-panel { position: sticky; top: 0; align-items: stretch; }
@container me-page (max-width: 900px) {
  .me-zones-layout { grid-template-columns: minmax(0, 1fr); }
  .me-ride-panel { position: static; order: -1; display: grid; grid-template-columns: 190px minmax(0, 1fr);
    align-items: center; gap: 10px 18px; padding: 14px 18px; }
  .me-ride-panel > .me-panel-head { grid-column: 1 / -1; }
  .me-ride-panel .me-ride-gauge > div { width: 180px; }
}
@container me-page (max-width: 440px) {
  .me-ride-panel { grid-template-columns: minmax(0, 1fr); }
}
.me-zones-table-panel .zs { margin: 4px 0 2px; }
.me-zone-table { display: flex; flex-direction: column; margin: 0 -8px; }
.me-zone, .me-zone-head { --cols: 70px minmax(110px, 1fr) minmax(96px, auto) 108px 60px;
  display: grid; grid-template-columns: var(--cols); align-items: center; gap: 8px;
  min-height: 44px; padding: 3px 8px; border-radius: var(--ridrs-radius-sm);
  box-shadow: inset 0 -1px 0 rgb(255 255 255 / .06); transition: background 90ms ease-out; }
.me-zone-table[data-columns="overview"] .me-zone { --cols: 56px minmax(110px, 1fr) auto; min-height: 34px; padding-block: 1px; }
.me-zone-table[data-columns="overview"] .me-zone-plain { color: var(--ridrs-text); }
.me-zone-table[data-columns="overview"] .me-zone-unconfigured .me-zone-plain { color: var(--ridrs-text-muted); }
.me-zone-table[data-columns="range"] :is(.me-zone, .me-zone-head) { --cols: 70px minmax(110px, 1fr) minmax(96px, auto) 60px; }
.me-zone-table[data-columns="shares"] :is(.me-zone, .me-zone-head) { --cols: 56px minmax(120px, 1fr) auto 96px 80px 60px; }
.me-zone[data-active] { background: color-mix(in srgb, var(--zone-color) 12%, transparent); }
.me-zone-head { min-height: 30px; box-shadow: inset 0 -1px 0 rgb(150 180 230 / .16);
  font: 600 10.5px var(--ridrs-font-mono); color: var(--ridrs-text-muted); letter-spacing: .1em; text-transform: uppercase; }
.me-zone-col-range, .me-zone-col-end, .me-zone-col-share { text-align: right; justify-self: end; }
.me-zone-col-zone { display: inline-flex; align-items: center; gap: 9px; }
.me-zone-swatch { flex: none; width: 10px; height: 10px; border-radius: 3px; background: var(--zone-color);
  box-shadow: 0 0 8px color-mix(in srgb, var(--zone-color) 60%, transparent); }
.me-zone-number { font: 700 13px var(--ridrs-font-mono); color: var(--ridrs-text); letter-spacing: .02em; }
.me-zone-field { min-height: 32px; min-width: 0; width: 100%; padding: 4px 8px; margin: 0 0 0 -8px; border: 0;
  border-radius: var(--ridrs-radius-sm); background: transparent; color: var(--ridrs-text); font: 500 14px var(--ridrs-font-text); }
.me-zone-field:not(:disabled):hover { background: rgb(7 11 20 / .45); box-shadow: var(--ridrs-edge); }
.me-zone-field:focus { outline: none; background: rgb(7 11 20 / .7); box-shadow: inset 0 0 0 1px var(--ridrs-accent); }
.me-zone-field:disabled { opacity: 1; color: var(--ridrs-text); -webkit-text-fill-color: var(--ridrs-text); }
.me-zone-plain { color: var(--ridrs-text-muted); font-size: 14px; }
.me-zone-range { font: 500 13px var(--ridrs-font-mono); color: var(--ridrs-text-muted); white-space: nowrap;
  font-variant-numeric: tabular-nums; }
.me-zone-col-end .zs-field-wrap, .me-zone-col-share .zs-field-wrap { justify-content: flex-end; align-items: center; }
.me-zone-col-end .zs-field { width: 58px; text-align: right; }
.me-zone-col-end .zs-unit, .me-zone-col-share .zs-unit { min-width: 2.6ch; }
.me-zone-col-share .zs-share-field { width: 50px; min-height: 30px; text-align: right; }
.me-zone-open { font: 500 12px var(--ridrs-font-mono); color: var(--ridrs-text-muted); letter-spacing: .06em;
  text-transform: uppercase; padding-right: 3.6ch; }
.me-zone-tools { display: inline-flex; justify-content: flex-end; gap: 2px; }
.me-zone-tool { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0;
  border-radius: var(--ridrs-radius-sm); background: transparent; color: var(--ridrs-text-muted); cursor: pointer; opacity: .45; }
.me-zone-tool .me-svg-icon { width: 15px; height: 15px; }
.me-zone:hover .me-zone-tool, .me-zone:focus-within .me-zone-tool, .me-zone-tool:focus-visible { opacity: 1; }
.me-zone-tool:not(:disabled):hover { color: var(--ridrs-accent); background: rgb(204 255 0 / .1); }
.me-zone-tool:focus-visible { outline: 2px solid var(--ridrs-focus, var(--ridrs-accent)); outline-offset: 1px; }
.me-zone-tool:disabled { opacity: .15; cursor: default; }
.me-zone-remove { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0;
  border-radius: var(--ridrs-radius-sm); background: transparent; color: var(--ridrs-text-muted); font-size: 18px; cursor: pointer; opacity: .45; }
.me-zone:hover .me-zone-remove, .me-zone:focus-within .me-zone-remove, .me-zone-remove:focus-visible { opacity: 1; }
.me-zone-remove:not(:disabled):hover { color: var(--ridrs-danger, #ff5c7a); background: rgb(255 92 122 / .1); }
.me-zone-remove:focus-visible { outline: 2px solid var(--ridrs-focus, var(--ridrs-accent)); outline-offset: 1px; }
.me-zone-remove:disabled { opacity: .15; cursor: default; }
.me-zone-unconfigured { opacity: .7; }
.me-zone-unconfigured .me-zone-swatch { background: transparent; box-shadow: inset 0 0 0 1.5px rgb(176 189 209 / .5); }
.me-zone-unconfigured-note { grid-column: span 2; justify-self: end; font: 500 11px var(--ridrs-font-mono);
  color: var(--ridrs-text-muted); letter-spacing: .06em; text-transform: uppercase; }
.me-zone-table[data-columns="range"] .me-zone-unconfigured-note { display: none; }
.me-zone-table[data-columns="shares"] .me-zone-unconfigured-note { grid-column: span 3; }
@container me-page (max-width: 560px) {
  .me-zone-table:not([data-columns="overview"]) :is(.me-zone, .me-zone-head) { --cols: 56px minmax(0, 1fr) 100px 60px; }
  .me-zone-table[data-columns="shares"] :is(.me-zone, .me-zone-head) { --cols: 56px minmax(0, 1fr) 100px 76px 60px; }
  .me-zone-table:not([data-columns="range"]):not([data-columns="overview"]) .me-zone-col-range { display: none; }
}
.me-zone-actions { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 2px; }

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
/* A zone section (ADR 0142): the ride's dial, the zones as a compact table, Edit; both sections
   share these columns, so dials, tables and buttons line up. A thin line parts the sections. */
.me-section + .me-section { padding-top: 12px; border-top: 1px solid rgb(255 255 255 / .07); }
.me-zone-overview { display: grid; grid-template-columns: 236px minmax(0, 460px) minmax(0, 1fr) auto; column-gap: 28px;
  align-items: center; }
.me-zone-overview .me-ride-gauge > div { width: 228px; }
.me-zone-overview-table { min-width: 0; padding-left: 28px; border-left: 1px solid rgb(255 255 255 / .08); }
.me-zone-overview-edit { grid-column: 4; align-self: start; margin-right: 20px; }
.me-zone-table[data-columns="overview"] :is(.me-zone, .me-zone-head) { --cols: 60px minmax(110px, 1fr) auto;
  border-radius: 0; }
.me-zone-table[data-columns="overview"] .me-zone { min-height: 30px; padding-block: 0; }
.me-zone-table[data-columns="overview"] .me-zone-head { min-height: 24px; }
.me-zone-table[data-columns="overview"] .me-zone[data-active] { background: color-mix(in srgb, var(--zone-color) 12%, transparent); }
@container me-page (max-width: 760px) {
  .me-zone-overview { grid-template-columns: minmax(0, 1fr); row-gap: 16px; }
  .me-zone-overview-table { padding-left: 0; border-left: 0; }
  .me-zone-overview-edit { grid-column: 1; }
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
`;
