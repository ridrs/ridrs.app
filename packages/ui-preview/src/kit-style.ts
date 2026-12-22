// SPDX-License-Identifier: AGPL-3.0-or-later

/** The ride and the sample in Settings share the window's title bar and edge spacing. */
export const HUD_INSETS = {
  '--ridrs-hud-inset-top': 'calc(var(--ridrs-title-bar, 0px) + 16px)',
  '--ridrs-hud-inset-bottom': '16px',
} as const;

/**
 * The shared controls of ridrs: one value per role (docs/design/unification). The main screen puts
 * this on the document once (`kinetic.tsx`), so a plugin that draws a dialog without a preview page
 * gets it too; the preview's pages carry it in `PREVIEW_CSS` as well.
 *
 * Buttons: 40 px (`--ridrs-control`), 32 px small, 56 px for the one main action of a screen; r12,
 * text face 500 at the body size. Primary is volt; secondary the raised surface with the edge;
 * danger the secondary with danger text. Chips and the back pill are pills.
 *
 * Dialogs: one backdrop, one frame (r16, line, edge and shadow) and one round 40 px close 16 px from
 * the corner, wherever the dialog comes from. The content insets 40 px (`--pv-inset-x`), the header has a 40 px display title (28 px
 * for a view inside a dialog) over a 52 × 3 volt bar and keeps clear of the close button; the
 * footer sticks to the bottom over the whole width, with a line on top, the tertiary action
 * (Reset) at the start and Cancel and the primary at the end.
 */
export const KIT_CSS = `
.pv-button, .pv-chip, .pv-icon { display: inline-flex; align-items: center; justify-content: center;
  gap: var(--ridrs-space-2); min-height: var(--ridrs-control); padding: 8px 14px; border: 0;
  border-radius: var(--ridrs-radius); background: var(--ridrs-surface-raised); box-shadow: var(--ridrs-edge);
  color: var(--ridrs-text); font: 500 var(--ridrs-size-body)/1.2 var(--ridrs-font-text); cursor: pointer; }
.pv-button:disabled, .pv-icon:disabled, .pv-chip:disabled { opacity: .45; cursor: default; }
.pv-primary { background: var(--ridrs-accent); box-shadow: none; color: var(--ridrs-accent-text); }
.pv-danger { color: var(--ridrs-danger); }
.pv-link { min-height: 28px; padding: 0; border-radius: 0; background: none; box-shadow: none;
  color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small); text-decoration: underline;
  text-underline-offset: 3px; }
.pv-sm { min-height: var(--ridrs-control-sm); padding: 6px 12px; font-size: var(--ridrs-size-small); }
.pv-lg { min-height: var(--ridrs-control-lg); padding: 0 24px; font-size: 17px; }
.pv-chip { border-radius: var(--ridrs-radius-pill); font-size: 14px; }
.pv-chip[aria-pressed="true"] { background: var(--ridrs-text); box-shadow: none; color: var(--ridrs-accent-text); }
.pv-back-pill { padding: 0 16px 0 12px; border-radius: var(--ridrs-radius-pill); background: var(--ridrs-card-quiet);
  font-size: 14px; }
.pv-icon { width: var(--ridrs-control); padding: 0; }
.pv-icon[aria-pressed="true"] { color: var(--ridrs-warn); }
.pv-favourite[aria-pressed="true"] { background: var(--ridrs-surface-raised);
  color: var(--ridrs-text); }
.pv-glyph { flex: none; width: 18px; height: 18px; background: currentColor;
  mask: var(--icon) center / contain no-repeat; -webkit-mask: var(--icon) center / contain no-repeat; }
.pv-icon[aria-pressed="true"] .pv-glyph { background: currentColor; }
.pv-favourite[aria-pressed="true"] .pv-glyph { background: var(--ridrs-favourite); }

/* A length chosen from a list (ADR 0174): − value +; Enter on the value starts adjusting, which shows in volt. */
.pv-duration { display: inline-flex; align-items: center; gap: var(--ridrs-space-2); }
.pv-duration .pv-icon { width: var(--ridrs-control-sm); min-height: var(--ridrs-control-sm); font-size: 18px; }
.pv-duration-value { min-width: 84px; padding: 4px 8px; border-radius: var(--ridrs-radius); text-align: center;
  border: 0; background: transparent; color: inherit;
  font: 500 var(--ridrs-size-body) var(--ridrs-font-mono); font-variant-numeric: tabular-nums; cursor: pointer; }
.pv-duration-value[data-adjusting] { background: var(--ridrs-accent); color: var(--ridrs-accent-text); }

/* A count at the top right of a round entry (the jobs, the bin): raised, or volt with data-tone="accent". */
.pv-count { position: absolute; top: -4px; right: -6px; min-width: 20px; padding: 1px 6px;
  border-radius: var(--ridrs-radius-pill); background: var(--ridrs-surface-raised); box-shadow: var(--ridrs-edge);
  color: var(--ridrs-text); font: 500 var(--ridrs-size-label) var(--ridrs-font-mono); font-variant-numeric: tabular-nums;
  text-align: center; }
.pv-count[data-tone="accent"] { background: var(--ridrs-accent); color: var(--ridrs-accent-text); }

.pv-dialog-backdrop { background: rgb(4 8 16 / .66); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.pv-dialog-frame { position: relative; overflow: hidden; border: 1px solid var(--ridrs-line);
  border-radius: var(--ridrs-radius-lg); background: var(--ridrs-bg); box-shadow: var(--ridrs-edge), 0 24px 64px rgb(0 0 0 / .5); }
.pv-dialog-close { position: absolute; top: 16px; right: 16px; z-index: 1; width: var(--ridrs-control);
  height: var(--ridrs-control); padding: 0; border: 0; border-radius: 50%; box-shadow: var(--ridrs-edge);
  background: var(--ridrs-card-quiet); color: var(--ridrs-text); cursor: pointer; }
:is(.pv-dialog-close, .pv-notice-dismiss)::before, :is(.pv-dialog-close, .pv-notice-dismiss)::after { content: "";
  position: absolute; top: 50%; left: 50%; width: 16px; height: 2px; border-radius: 1px; background: currentColor; }
:is(.pv-dialog-close, .pv-notice-dismiss)::before { transform: translate(-50%, -50%) rotate(45deg); }
:is(.pv-dialog-close, .pv-notice-dismiss)::after { transform: translate(-50%, -50%) rotate(-45deg); }

/* A notification over the page (ADR 0268): text, actions and the cross in one row; in a narrow window
   the actions go under the text. */
.pv-notice { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center;
  gap: var(--ridrs-space-3) var(--ridrs-space-4); padding: var(--ridrs-space-4);
  border-radius: var(--ridrs-radius-lg); background: var(--ridrs-card-quiet); color: var(--ridrs-text);
  box-shadow: inset 0 0 0 1px var(--ridrs-warn), var(--ridrs-shadow);
  font: var(--ridrs-size-body)/1.4 var(--ridrs-font-text); }
.pv-notice-text > * { display: block; }
.pv-notice-text strong { font-weight: 500; }
.pv-notice-text span { color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small);
  font-variant-numeric: tabular-nums; }
.pv-notice-actions { display: flex; flex-wrap: wrap; gap: var(--ridrs-space-2); }
.pv-notice-dismiss { position: relative; width: var(--ridrs-control); height: var(--ridrs-control); padding: 0;
  border: 0; border-radius: 50%; background: transparent; color: var(--ridrs-text-muted); cursor: pointer; }
[data-breakpoint="compact"] .pv-notice { grid-template-columns: minmax(0, 1fr) auto; }
[data-breakpoint="compact"] .pv-notice-dismiss { grid-area: 1 / 2; }
[data-breakpoint="compact"] .pv-notice-actions { grid-column: 1 / -1; }
[data-breakpoint="compact"] .pv-notice-actions > * { flex: 1; }

.pv-dialog-content { --pv-inset-x: var(--ridrs-space-6); --pv-inset-top: 32px; --pv-inset-bottom: var(--ridrs-space-5);
  display: flex; flex-direction: column; gap: var(--ridrs-space-5); min-height: 100%;
  padding: var(--pv-inset-top) var(--pv-inset-x) var(--pv-inset-bottom); }
[data-breakpoint="compact"] .pv-dialog-content { --pv-inset-x: var(--ridrs-space-4);
  --pv-inset-top: var(--ridrs-space-4); --pv-inset-bottom: var(--ridrs-space-4); }
/* The close button sits 16 px from the dialog's corner and is a control wide: the header keeps
   clear of it, whatever the inset. */
.pv-dialog-head { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 20px;
  padding: 0 max(0px, calc(16px + var(--ridrs-control) + var(--ridrs-space-2) - var(--pv-inset-x, 40px))) 18px 0; }
.pv-dialog-head::after { content: ""; position: absolute; left: 0; bottom: 0; width: 52px; height: 3px;
  background: var(--ridrs-accent); }
.pv-dialog-head > .pv-glyph { width: 40px; height: 40px; }
.pv-dialog-head > h1 { flex: 1 1 auto; min-width: 0; margin: 0; font-size: var(--ridrs-size-hero); line-height: 1;
  letter-spacing: .01em; }
.pv-dialog-head[data-sub] > h1 { font-size: var(--ridrs-size-value); }
.pv-dialog-head[data-sub] > .pv-glyph { width: 28px; height: 28px; }
.pv-dialog-over { display: flex; flex: 1 0 100%; align-items: center; gap: var(--ridrs-space-3); margin-bottom: 10px; }
.pv-dialog-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--ridrs-space-3); }
.pv-dialog-intro { flex: 1 0 100%; margin: 0; color: var(--ridrs-text-muted); }
[data-breakpoint="compact"] .pv-dialog-head > h1 { font-size: 32px; }
[data-breakpoint="compact"] .pv-dialog-head[data-sub] > h1 { font-size: 24px; }
.pv-dialog-foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--ridrs-space-3);
  padding: var(--ridrs-space-4) var(--pv-inset-x, 40px) 20px; border-top: 1px solid var(--ridrs-line);
  background: linear-gradient(to bottom, rgb(9 13 23 / .92), #070a12); }
/* In scrolling content the footer sticks to the bottom and reaches over the content's padding. */
.pv-dialog-content > .pv-dialog-foot { position: sticky; bottom: 0; z-index: 2;
  margin: auto calc(-1 * var(--pv-inset-x, 40px)) calc(-1 * var(--pv-inset-bottom, 24px)); }
/* Unsaved changes wait: the line on top turns volt. */
.pv-dialog-foot[data-dirty] { border-top-color: rgb(204 255 0 / .35); }
.pv-dialog-foot-end { display: flex; flex-wrap: wrap; align-items: center; gap: var(--ridrs-space-3); margin-left: auto; }
`;

/**
 * A round action of the top bar, 44 px: the main screen's global actions and the entries in the
 * menu's footer (the jobs, the bin). Each host scopes it to its own contract (`selector`); the
 * page that is open shows its action raised, in volt.
 */
export function topBarActionCss(selector: string): string {
  return `${selector} { position: relative; display: grid; place-items: center; width: 44px; height: 44px;
  padding: 0; border: 0; border-radius: 50%; background: var(--ridrs-card-quiet); box-shadow: var(--ridrs-edge);
  color: var(--ridrs-text); cursor: pointer; }
${selector}[aria-current="page"] { background: var(--ridrs-surface-raised); color: var(--ridrs-accent); }`;
}
