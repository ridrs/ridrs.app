// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The look of the editor: the design tokens of ridrs (docs/design/unified), so light and dark follow
 * the app. Cards with the light edge, mono labels, volt for the action and the selection, cyan
 * only for the focus and for information. A workbench screen (pointer and touch first): rows and
 * buttons are large enough to hit, and every control keeps the shared focus ring.
 *
 * Layout: the header with the name and the numbers in one band, then the step tree as a narrow
 * column beside the profile, with the inspector under the profile; a narrow editor is one column.
 */
const CSS = `
.we-page { box-sizing: border-box; container-type: inline-size; display: flex; flex-direction: column; gap: 14px;
  width: 100%; padding: 14px 20px 24px; color: var(--ridrs-text); font: 500 var(--ridrs-size-body, 15px) var(--ridrs-font-text); }
.we-page *, .we-page *::before, .we-page *::after { box-sizing: border-box; }
.we-icon { flex: none; display: block; }

/* Header, one band: the trail above the name, then the focus, the numbers and the actions. */
.we-top { display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto; grid-template-areas:
  "crumbs focus numbers actions" "name focus numbers actions"; align-items: center; gap: 0 20px;
  padding-bottom: 10px; border-bottom: 1px solid var(--ridrs-line); }
.we-top .we-hero { display: contents; }
.we-top .we-crumbs { grid-area: crumbs; }
.we-top .we-workout-input { grid-area: name; }
.we-top .we-focus-chip { grid-area: focus; }
.we-top .we-numbers { grid-area: numbers; }
.we-top .we-actions { grid-area: actions; }
@container (max-width: 980px) {
  .we-top { grid-template-columns: auto minmax(0, 1fr); grid-template-areas: "crumbs actions" "name name" "focus numbers"; gap: 6px 16px; }
  .we-top .we-numbers { justify-self: end; }
}
.we-crumbs { display: flex; align-items: baseline; gap: 10px; min-width: 0; font-family: var(--ridrs-font-display);
  font-style: italic; text-transform: uppercase; color: var(--ridrs-text-muted); }
.we-crumb { color: var(--ridrs-info); font-size: var(--ridrs-size-small, 13px); }
.we-crumb::after { content: '/'; margin-left: 10px; color: var(--ridrs-text-muted); }
.we-page h1.we-crumb-current { margin: 0; font-size: var(--ridrs-size-small, 13px); color: var(--ridrs-text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.we-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
.we-status { display: inline-flex; align-items: center; gap: 6px; padding: 0 6px; color: var(--ridrs-text-muted);
  font-size: var(--ridrs-size-small, 13px); }
.we-status::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--ridrs-ok); }
.we-status[data-dirty]::before { background: var(--ridrs-warn); }
.we-status[data-dirty] { color: var(--ridrs-text); }

.we-hero { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; }
.we-page input.we-workout-input { width: 100%; min-width: 0; min-height: 40px; margin-left: -10px; padding: 0 10px; border: 0;
  border-radius: var(--ridrs-radius-sm); background: transparent; box-shadow: none;
  font: 600 26px var(--ridrs-font-display); font-style: italic; letter-spacing: .01em; color: var(--ridrs-text); }
.we-page input.we-workout-input:hover { background: var(--ridrs-surface); }
.we-page input.we-workout-input[aria-invalid="true"] { box-shadow: inset 0 -2px 0 var(--ridrs-danger); }
.we-page select.we-focus-chip { min-height: 32px; padding: 4px 14px; border: 0; border-radius: var(--ridrs-radius-pill);
  font: 500 12px var(--ridrs-font-mono); letter-spacing: .1em; text-transform: uppercase; color: var(--ridrs-text);
  background-color: var(--ridrs-surface-raised); box-shadow: var(--ridrs-edge); }
.we-numbers { display: flex; gap: 0; margin: 0; }
.we-numbers > div { display: flex; flex-direction: column-reverse; gap: 2px; padding: 0 18px; border-left: 1px solid var(--ridrs-line); }
.we-numbers dt { color: var(--ridrs-text-muted); font: 500 11px var(--ridrs-font-mono); letter-spacing: .12em; text-transform: uppercase; }
.we-numbers dd { margin: 0; font-size: 22px; font-variant-numeric: tabular-nums; white-space: nowrap; }

.we-messages { display: flex; flex-direction: column; gap: 6px; }
.we-notice { margin: 0; padding: 8px 12px; border-radius: var(--ridrs-radius-sm); background: var(--ridrs-surface);
  box-shadow: inset 3px 0 0 var(--ridrs-info); color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small, 13px); }
.we-messages ul.we-error { margin: 0; padding: 8px 12px 8px 30px; border-radius: var(--ridrs-radius-sm);
  background: var(--ridrs-surface); box-shadow: inset 3px 0 0 var(--ridrs-danger); }

/* Cards. */
.we-card { position: relative; padding: 16px; border-radius: var(--ridrs-radius); background: var(--ridrs-card-quiet);
  box-shadow: var(--ridrs-edge); min-width: 0; }
.we-page .we-label { margin: 0; color: var(--ridrs-info); font: 500 11px var(--ridrs-font-mono); letter-spacing: .12em;
  text-transform: uppercase; }
.we-hint { margin: 0; color: var(--ridrs-text-muted); font-size: var(--ridrs-size-small, 13px); }
.we-profile { display: flex; flex-direction: column; gap: 10px; }
.we-profile-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 24px; }
.we-zones-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; }
.we-zones { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 0; }
.we-zones > div { display: flex; align-items: baseline; gap: 6px; }
.we-zones dt { color: var(--ridrs-info); font: 500 12px var(--ridrs-font-mono); }
.we-zones dd { margin: 0; font-variant-numeric: tabular-nums; }
.we-zones [data-empty] { opacity: .5; }

/* Main: the step tree as a narrow column beside the profile; the inspector under the profile. */
.we-main { display: grid; grid-template-columns: minmax(340px, 420px) minmax(0, 1fr); grid-template-rows: auto 1fr;
  grid-template-areas: "steps profile" "steps inspector"; gap: 16px; align-items: start; }
.we-main > .we-steps-card { grid-area: steps; }
.we-main > .we-profile { grid-area: profile; }
.we-main > .we-inspector { grid-area: inspector; }
@container (max-width: 860px) {
  .we-main { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-template-areas: "profile" "steps" "inspector"; }
}
.we-steps-card { display: flex; flex-direction: column; gap: 10px; }
.we-steps-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.we-empty { padding: 18px 8px; text-align: center; }

/* The tree: compact rows, the steps of a block indented under it along a line. */
.we-tree { display: flex; flex-direction: column; gap: 3px; margin: 0; padding: 0; list-style: none; }
.we-tree .we-tree { position: relative; margin: 4px 0 2px 22px; padding-left: 12px; }
.we-tree .we-tree::before { content: ''; position: absolute; left: 0; top: 0; bottom: 14px; width: 2px; border-radius: 1px;
  background: var(--we-thread, rgb(0 240 255 / .45)); }
.we-tree[data-depth="3"] { --we-thread: rgb(255 255 255 / .32); }
.we-tree[data-depth="4"] { --we-thread: rgb(0 240 255 / .25); }
.we-tree[data-depth="5"] { --we-thread: rgb(255 255 255 / .2); }
/* Deeper than four levels the rows stop moving right, so a row keeps room for its text. */
.we-tree[data-depth="5"], .we-tree[data-depth="6"], .we-tree[data-depth="7"], .we-tree[data-depth="8"] { margin-left: 6px; }

.we-row { position: relative; display: grid; grid-template-columns: 22px 36px auto minmax(0, 1fr) auto 28px; align-items: center;
  gap: 6px; min-height: 36px; padding: 1px 6px 1px 4px; border-radius: var(--ridrs-radius-sm); background: var(--ridrs-surface);
  cursor: pointer; transition: background var(--ridrs-ease, .15s); }
.we-row:not([data-block]) { grid-template-columns: 22px 36px minmax(0, 1fr) auto 28px; }
.we-row:hover { background: var(--ridrs-surface-raised); }
.we-row[data-block] { background: linear-gradient(90deg, rgb(255 255 255 / .06), transparent 60%), var(--ridrs-surface); }
.we-row[aria-selected="true"] { background: var(--ridrs-surface-raised); box-shadow: inset 3px 0 0 var(--ridrs-accent), inset 0 0 0 1px rgb(204 255 0 / .35); }
.we-row[data-invalid] { box-shadow: inset 3px 0 0 var(--ridrs-danger); }
.we-row[data-dragged] { opacity: .45; }
/* Inset: WebKit cuts an outside ring off at the edge of a composited card. */
.we-row:focus-visible { outline: var(--ridrs-focus-ring); outline-offset: -3px; }
.we-row[data-over]::before { content: ''; position: absolute; left: 0; right: 0; top: -3px; height: 2px; border-radius: 1px; background: var(--ridrs-accent); }
.we-grip { display: grid; place-items: center; width: 22px; height: 32px; padding: 0; border: 0; border-radius: 6px;
  background: transparent; color: var(--ridrs-text-muted); cursor: grab; }
.we-grip:hover { color: var(--ridrs-text); background: rgb(255 255 255 / .06); }
.we-number { color: var(--ridrs-text-muted); font: 500 12px var(--ridrs-font-mono); font-variant-numeric: tabular-nums;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.we-step-text { display: flex; align-items: center; gap: 8px; min-width: 0; }
.we-step-text > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.we-row[data-block] .we-step-text { font-family: var(--ridrs-font-display); font-style: italic; text-transform: uppercase; letter-spacing: .02em; }
.we-row[data-block] .we-step-text .we-icon { color: var(--ridrs-info); }
.we-facts { display: flex; align-items: center; justify-content: flex-end; gap: 10px; min-width: 0; font-variant-numeric: tabular-nums; }
.we-length { min-width: 40px; text-align: right; color: var(--ridrs-text); white-space: nowrap; }
.we-target { min-width: 0; color: var(--ridrs-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.we-row[data-block] .we-length, .we-row[data-block] .we-target { color: var(--ridrs-text-muted); }
.we-chip { padding: 2px 8px; border-radius: var(--ridrs-radius-pill); background: rgb(255 255 255 / .08); color: var(--ridrs-text-muted);
  font: 500 10px var(--ridrs-font-mono); letter-spacing: .1em; text-transform: uppercase; }
.we-icon-button { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 8px;
  background: transparent; color: var(--ridrs-text-muted); cursor: pointer; }
.we-icon-button:hover, .we-icon-button[aria-expanded="true"] { color: var(--ridrs-text); background: rgb(255 255 255 / .08); }
.we-fold .we-icon { transform: rotate(-90deg); transition: transform var(--ridrs-ease, .15s); }
.we-fold[data-open] .we-icon { transform: none; }
.we-row-error { margin: 2px 0 2px 76px; }
.we-error { margin: 0; color: var(--ridrs-danger); font-size: var(--ridrs-size-small, 13px); }
.we-drop { min-height: 4px; border-radius: var(--ridrs-radius-sm); }
.we-drop[data-active] { min-height: 14px; }
.we-drop[data-over] { min-height: 30px; outline: 2px dashed var(--ridrs-accent); outline-offset: -2px; }

/* The menu of a row. */
.we-menu-place { position: relative; display: grid; place-items: center; }
.we-menu { position: absolute; z-index: 20; top: calc(100% + 4px); right: 0; display: flex; flex-direction: column; min-width: 230px;
  padding: 6px; border-radius: var(--ridrs-radius); background: var(--ridrs-surface-raised); box-shadow: var(--ridrs-edge), var(--ridrs-shadow); }
.we-menu [role="menuitem"] { padding: 9px 12px; border: 0; border-radius: 8px; background: transparent; color: var(--ridrs-text);
  font: inherit; font-size: var(--ridrs-size-small, 13px); text-align: left; cursor: pointer; }
.we-menu [role="menuitem"]:hover:not([disabled]) { background: rgb(255 255 255 / .08); }
.we-menu [role="menuitem"][disabled] { opacity: .4; cursor: default; }
.we-menu [role="menuitem"][data-danger] { color: var(--ridrs-danger); }

/* The palette of new steps. */
.we-add { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; padding-top: 12px; border-top: 1px solid var(--ridrs-line); }
.we-add-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; }
.we-add-head .we-label { display: inline-flex; align-items: center; gap: 6px; }
.we-add-kinds { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 6px; }
.we-kind { display: flex; flex-direction: column; align-items: center; gap: 6px; min-height: 68px; padding: 10px 6px 8px; border: 0;
  border-radius: var(--ridrs-radius-sm); background: var(--ridrs-surface); box-shadow: var(--ridrs-edge); color: var(--ridrs-text);
  font: inherit; font-size: 12px; line-height: 1.2; text-align: center; cursor: pointer; }
.we-kind .we-icon { color: var(--ridrs-info); }
.we-kind:hover { background: var(--ridrs-surface-raised); }

/* The inspector: the properties of the selection only. */
.we-inspector { position: sticky; top: 12px; display: flex; flex-direction: column; gap: 14px; }
/* Wide under the profile: the fields side by side, long text across. */
.we-inspector-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.we-page h2.we-inspector-heading { margin: 4px 0 0; font-size: var(--ridrs-size-title, 19px); line-height: 1.15; word-break: break-word; }
.we-inspector-body { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px 16px; align-items: start; }
.we-inspector-body > :has(textarea), .we-inspector-body > p { grid-column: 1 / -1; }
.we-inspector-body > .we-pair { grid-column: span 2; }
.we-inspector-foot { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 12px; border-top: 1px solid var(--ridrs-line); }
.we-inspector-foot .we-danger { margin-left: auto; }
.we-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.we-pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 10px; }
.we-fact-line { margin: 0; color: var(--ridrs-text); }
.we-page .we-inspector input, .we-page .we-inspector select, .we-page .we-inspector textarea { width: 100%; min-height: 40px;
  padding: 8px 12px; border: 0; border-radius: var(--ridrs-radius-sm); background: var(--ridrs-surface); box-shadow: var(--ridrs-edge);
  color: inherit; font: inherit; }
.we-page .we-inspector textarea { resize: vertical; min-height: 64px; }
.we-page .we-inspector input[type="checkbox"] { width: 18px; min-height: 18px; padding: 0; accent-color: var(--ridrs-accent); }
.we-page .we-inspector [aria-invalid="true"] { box-shadow: inset 0 0 0 1.5px var(--ridrs-danger); }
.we-segments { display: flex; padding: 3px; border-radius: var(--ridrs-radius-sm); background: var(--ridrs-surface); box-shadow: var(--ridrs-edge); }
.we-segments [role="radio"] { flex: 1; min-height: 34px; padding: 4px 8px; border: 0; border-radius: 6px; background: transparent;
  color: var(--ridrs-text-muted); font: inherit; font-size: var(--ridrs-size-small, 13px); cursor: pointer; }
.we-segments [role="radio"][aria-checked="true"] { background: var(--ridrs-text); color: var(--ridrs-bg); }
.we-check { display: inline-flex; align-items: center; gap: 8px; font-size: var(--ridrs-size-small, 13px); cursor: pointer; }
.we-song { display: flex; flex-direction: column; gap: 6px; }

/* Buttons: a raised surface with the edge; the primary is volt. */
.we-button { min-height: 38px; padding: 6px 16px; border: 0; border-radius: var(--ridrs-radius-sm); background: var(--ridrs-surface-raised);
  box-shadow: var(--ridrs-edge); color: inherit; font: inherit; font-size: var(--ridrs-size-small, 13px); cursor: pointer; }
.we-button:hover:not([disabled]) { filter: brightness(1.15); }
.we-button[disabled] { opacity: .4; cursor: default; }
.we-quiet { background: transparent; }
.we-primary { background: var(--ridrs-accent); box-shadow: none; color: #07090e; font-family: var(--ridrs-font-display);
  font-style: italic; text-transform: uppercase; letter-spacing: .04em; padding: 6px 22px; }
.we-danger { color: var(--ridrs-danger); }
`;

export function EditorStyles() {
  return <style>{CSS}</style>;
}
