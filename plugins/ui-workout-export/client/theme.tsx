// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The look of the export: the design tokens of the main screen (ADR 0058, 0074), so light and
 * dark follow the app; class names carry the plugin's prefix and the Kinetic endings (`-title`,
 * `-label`, `-eyebrow`). Warnings are amber, a refusal red; the focused control has the focus ring.
 */
const CSS = `
/* Back and Save start the row, as the page's other blocks do. */
.wx-page > .pv-button { align-self: flex-start; }
.wx-page { box-sizing: border-box; display: flex; flex-direction: column; gap: 18px; max-width: 640px;
  margin: 0 auto; padding: 24px; color: var(--ridrs-text); font: 500 15px var(--ridrs-font-text); }
.wx-page h2 { margin: 0 0 8px; font-size: 15px; color: var(--ridrs-text-muted); }
.wx-title { margin: 0; font-size: 28px; font-weight: 500; }
.wx-label, .wx-hint { color: var(--ridrs-text-muted); font-size: 13px; }
.wx-formats { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; border: 0; }
.wx-format { position: relative; }
.wx-format input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
/* A format is a chip (the kit's); the chosen one has the chip's pressed fill. */
.wx-format input:checked + .pv-chip { background: var(--ridrs-text); box-shadow: none; color: var(--ridrs-accent-text); }
:root[data-input-mode="keyboard"] .wx-format input:focus + span,
:root[data-input-mode="pointer"]:not([data-cursor-hidden]) .wx-format:hover input + span {
  outline: var(--ridrs-highlight-ring, var(--ridrs-focus-ring));
  outline-offset: var(--ridrs-highlight-offset, 2px); }
.wx-list { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.wx-warning { padding: 8px 12px; border-radius: var(--ridrs-radius-sm);
  background: color-mix(in srgb, var(--ridrs-warn) 10%, var(--ridrs-surface)); }
.wx-refusal { padding: 12px 16px; border-radius: var(--ridrs-radius-sm);
  background: color-mix(in srgb, var(--ridrs-danger) 10%, var(--ridrs-surface)); }
.wx-refusal p { margin: 4px 0 0; }
.wx-place { color: var(--ridrs-text-muted); font-size: 13px; }
`;

export function ExportStyles() {
  return <style>{CSS}</style>;
}
