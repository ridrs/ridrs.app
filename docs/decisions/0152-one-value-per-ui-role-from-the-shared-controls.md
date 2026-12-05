<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0152: One Value per UI Role, from the Shared Controls

Status: proposed on 2026-12-05, on the maintainer's request. Builds on [ADR 0059](0059-app-areas-as-a-clickable-preview.md) (the preview kit) and the design language of [`docs/design/unified`](../design/unified/README.md); the measurements and decisions are in [`docs/design/unification`](../design/unification/README.md).

## Context

Every UI plugin draws its own buttons, dialog headers and footers in its own CSS. Reworked one at a time, they drifted: dialog titles come in eight sizes (26 to 46 px), main buttons from 36 to 64 px high, rounded or pill, at weight 500 or 600; the Drivetrain editor and Edit profile have the same layout with different numbers; the briefing has its own dialog frame and a 50 px close button. The maintainer asked for unification, not a redesign: what is almost the same should be the same.

## Decision

- **One value per role**, chosen as the value most screens already use or the existing token, as listed in [`docs/design/unification/README.md`](../design/unification/README.md). The maintainer decided the four open points on 2026-12-05: secondary buttons are r12 (pills only for chips and the back pill); the titles of Search and Settings are display capitals like every dialog's; the Garage title is 40 px; a selected chip is filled light everywhere.
- **The values live in `@ridrs/ui-preview`.** It already was the kit the UI plugins share. `TOKENS` moves there from `ui-main-screen`, with a spacing scale (`--ridrs-space-1…6`: 4, 8, 12, 16, 24, 40) and control heights (`--ridrs-control-sm / -control / -control-lg`: 32, 40, 56). `KIT_CSS` holds the controls: `pv-button` with `pv-primary`, `pv-danger`, `pv-link`, `pv-sm`, `pv-lg`; `pv-chip`, `pv-icon`, `pv-back-pill`; `pv-dialog-backdrop`, `pv-dialog-frame` and `pv-dialog-close`, which the main screen's dialog and a dialog of its own (the briefing) both use; `pv-dialog-content`, `pv-dialog-head` and `pv-dialog-foot`. React parts over them: `Button`, `IconButton`, `BackPill`, `Chip`, `DialogContent`, `DialogHeader`, `DialogFooter`.
- **The main screen puts `KIT_CSS` on the document** with the tokens, so a plugin that draws a dialog without a preview page has the controls too.
- **No exception for dialog titles.** The rule that set `.ms-dialog .pv-title h1` in the text face goes; so does the `!important` copy of the selected chip's rule in `kinetic.tsx`.
- **A guardrail.** `pnpm check:ui-values` (part of `pnpm lint`) counts per UI plugin the literal hex colours, pixel font sizes and corner radii, and fails above `scripts/ui-values-baseline.json`. A plugin that has fewer tightens the baseline with `--update`; the count only goes down. Since step 6 it also counts **role rules**: a rule whose selector ends in the plugin's own button, close, dialog frame or dialog footer class and sets a height, padding, radius or font in px. Their baseline is 0, except for the plugins that have not moved yet.
- **A measuring page.** `apps/native/ui-audit.html`, served by the dev server only, starts the app in a plain browser without the plugins that need Tauri; `ridrsAudit.measure()` gives the open dialog's frame, close, title, header, footer and buttons.

## Consequences

- No plugin changes its look in this step except where it already used the kit: `pv-button` text is 15 px (the body size) instead of 14 px, and the titles of Search and Settings are display capitals.
- The plugins move onto the parts one step at a time ([`migration-plan.md`](../design/unification/migration-plan.md)); each step lowers the baseline for its plugins.
- A third-party component library is not part of this. Should one come later, it replaces one `Button` and one dialog header instead of eleven.
