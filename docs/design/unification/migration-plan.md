<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# UI unification: migration plan (2026-12-05)

Brings every plugin onto the values in [`README.md`](README.md). **No redesign:** nothing gets a new look; each element takes the value most screens already have. A step is done when its screens measure the same as the table in the README, not when they "look right".

## Where the shared parts live

`packages/ui-preview` is already the shared UI package: 12 plugins use its `pv-button`, `pv-chip`, `pv-icon` and `PREVIEW_CSS`, and dependency-cruiser keeps it to contracts, SDK and React. It becomes the one home of the components; no new package and no third-party library is needed for this step.

The tokens stay CSS custom properties (every plugin renders inside `.ms-root`, so they already reach everyone). Only their **source** moves: `TOKENS` goes from `plugins/ui-main-screen/client/kinetic.tsx` to `packages/ui-preview`, and `ui-main-screen` imports it from there.

## Step 0: foundation (one branch, first, nothing else starts before it is merged)

1. Tokens: add `--ridrs-space-1…6` (4, 8, 12, 16, 24, 40) and `--ridrs-control-sm / -control / -control-lg` (32, 40, 56); give `#141d2e` its existing equivalent `--ridrs-surface-raised`. Move `TOKENS` into `ui-preview`.
2. Components in `ui-preview`, each a thin React part over a `pv-` class, so plugins can take the class alone where a component does not fit:
   - `Button`: `variant` primary, secondary, danger, link; `size` sm, md, lg (lg = the one hero action). `pv-button` keeps its name and already has the md values.
   - `IconButton` (40 square r12), `BackPill` (40 pill), `Chip` (existing `pv-chip`).
   - `DialogHeader`: title (40 px, or 28 px with `sub`), optional icon, accent bar 52×3, actions slot, right padding that clears the close.
   - `DialogFooter`: `start` slot (Reset) and `end` slot (Cancel, primary), border-top line, padding 16 40 20, gap 12.
3. `kinetic.tsx`: remove the `HERO` exception (Search and Settings titles become caps display) and the `!important` copy of the `.pv-chip[aria-pressed]` rule.
4. Measurement page: commit the audit page as a dev-only entry (`apps/native/ui-audit.html`, served by `native-web-dev`, not in the build; `check-native-bundle` stays green) plus a small script that prints the measured values per dialog. Every later step runs it before and after.
5. Guardrail: `scripts/check-ui-values.ts` in `pnpm lint` counts, per `ui-*` plugin, literal hex colours, `font-size: Npx`, `border-radius: Npx` and `height` on buttons outside `ui-preview`. A committed baseline may only go down; a step lowers it for its plugins.
6. ADR (next free number, after checking all branches and worktrees for numbers in use): "one value per UI role, from `ui-preview`".

## Steps 1–4: plugins, largest drift first

Step 1 is on the branch `feat/ui-unification-briefing` (2026-12-05). The frame, backdrop and close button moved into the kit for it (`pv-dialog-frame`, `pv-dialog-backdrop`, `pv-dialog-close`), and the main screen's dialog uses them too, so a dialog that is not the main screen's draws exactly like one that is. The footer reaches over the content's padding only inside `pv-dialog-content`.

Step 2 is on the branch `feat/ui-unification-editors`, from step 1 (2026-12-05). Garage and Me are both `pv-dialog-content` pages now. Their editors (Drivetrain editor, Edit profile) share `DialogHeader sub` with a `BackPill` and `DialogFooter` with Reset on the left. `DialogHeader` and `DialogFooter` pass other attributes through (`data-testid`, `data-dirty`), and a footer with `data-dirty` gets a volt top line, as Edit profile had. Me's Edit and source pills are 40 px with 14 px text. The `me-ed-link` inline links stay as they are: they are text links inside a sentence, not buttons.

Step 3 is on the branch `feat/ui-unification-menus`, from step 2 (2026-12-05). Search and Settings have `DialogHeader` (40 px display title, the preview label at the end, the intro under it); Search no longer uses the page layout `AreaPage`. The licenses page inside Settings is a sub-view: 28 px title with Back as a `BackPill` above it. Settings' text links (`st-link`) are the kit's link button, which now has the underline. Devices keeps its centred setup layout and the round Back of its details; its title is 40 px and Close / Done is the lg primary (56, r12, 17 px). The round 44 px top-bar button is one rule in the kit, `topBarActionCss(selector)`, used by the main screen's actions and the menu's footer; the top bar's greeting is a page title and stays as it is.

Step 4 is on the branch `feat/ui-unification-training`, from step 3 (2026-12-05). `ui-workout-editor` and `ui-workout-details` are left out: the branch `feat/workout-editor-tree` reworks both (ADR 0151), and they follow once it is merged. Workout import is a main-screen dialog and has `DialogHeader` and `DialogFooter` (status at the start, Clear and Import at the end). The export has its own prefix `wx-` (it clashed with the editor's `we-`), a `BackPill`, the primary for Save and chips for the formats. The week's arrows are `IconButton`s. The training plan's and Strava's buttons are the link button and the small button (Strava keeps its colour). The bin's actions have gap 12 and the kit's danger button; the jobs' and the bin's counts are one kit class, `pv-count`. Next ride's Start is the lg primary without the glow, disabled at the kit's opacity, and its small buttons are the kit's small button.

Step 5 is on the branch `feat/ui-unification-ride`, from step 4 (2026-12-05). The ride's dialog (`as-dialog`) uses the kit's backdrop, frame and close and keeps only its size. In the ride menu the title is 40 px (was 46), Back to ride is the lg primary (17 px / 500, was 18 / 700) and Finish ride the lg danger button (danger text on the raised surface, was a tinted fill with a red border). The debriefing's buttons are the kit's: Save the lg primary, Delete the link button, Yes the danger button; the unused `db-quiet` is gone. Ride recovery's two buttons are the kit's. Left as they are: the HUD's round 56 px controls, the ride menu's list rows (`rm-row`) and close, the debriefing's 32 px title (a screen, not a dialog). Not seen in the browser: a ride does not start on the audit page; the scenarios cover the markup, a ride with the BLE simulator the look.

Step 6 is on the branch `feat/ui-unification-closeout`, from step 5 (2026-12-05). The guardrail counts role rules (ADR 0152), baseline 0 everywhere but `ui-workout-editor` and `ui-workout-details` (1 each, until `feat/workout-editor-tree` is merged and they move). The ride menu's close is the kit's dialog close, 16 px from the corner (it sat at the header's corner). Rules no markup uses are gone (`me-panel-head`, `me-ride-zone`, `me-sec-index`, `db-section*`, `db-more`, `ga-about`, `rm-num` and others; after the rebase onto `main`, where the ride menu takes the shared selection list `@ridrs/ui-selection`, also `db-option`, `db-options` and `db-group`) and so is the unused `x.svg` of the debriefing. The README has the measured table after the migration.

Each step is one branch, needs only step 0, and touches only its plugins, so steps 1–4 can run in parallel.

| Step | Plugins | What changes |
|---|---|---|
| 1. Before you ride | `ui-briefing` | own frame `br-dialog` onto the shared dialog frame; close 50 → 40; Confirm 64 px r16 22 px → lg (56, r12, 17 px); Back → secondary; filters `br-filter` (29 px r8) → `Chip`; header and footer → `DialogHeader` / `DialogFooter` |
| 2. The editor twins | `ui-garage`, `ui-area-me` | Garage title 46 → 40; Drivetrain editor and Edit profile share `DialogHeader sub` + `DialogFooter`; pill buttons (46 / 40 / 34 px, weight 600, glow) → `Button` md/sm r12; `ga-option` selected → light fill; me-head accent bar 48×2 → 52×3; `me-head-edit` literal gradient → token |
| 3. Main-menu dialogs | `ui-devices`, `ui-settings`, `ui-search`, `ui-main-menu`, `ui-main-top-bar` | Devices title 34 → 40, Continue 50 px → lg; Settings header padding 28 88 20 40 → shared; `st-link` → link button; `mm-footer` = `ms-actions` (exact copy) → one rule |
| 4. Training and library | `ui-workout-editor`, `ui-workout-export`, `ui-workout-import`, `ui-workout-details`, `ui-training-plan`, `ui-area-training`, `ui-recycle-bin`, `ui-jobs`, `ui-next-ride` | `we-primary` gets the accent fill; workout-page pills with 1.5 px border → secondary; `ui-workout-export` gets its own prefix (clashes with the editor's `we-page`); `tw-nav` = `pv-icon` → `IconButton`; `sv-*` = `rt-*` → one rule; footer gaps 8 → 12 |

## Step 5: ride screens

`ui-debriefing`, `ui-ride-recovery`, the ride-quality dialog, `ui-hud-gauges` controls (Pause, ERG, Finish). These need a running ride: verify with the BLE simulator or a replay, not only the audit page. The HUD icon sizes (56 round) stay as they are; only literal colours, the danger style (`rm-finish` tinted fill → danger text) and the dialog parts change.

## Step 6: close out

- Guardrail baseline to zero for the roles covered (buttons, dialog headers and footers, frames); the check then fails on any new literal.
- Remove the class rules no plugin uses any more.
- Run the measurement page over every dialog and update the README table to "all one value".

## Each branch, before merge

- The audit page values before and after, for the dialogs of that step, in the PR description; a screenshot pair only where the change is visible.
- `pnpm lint` (with the guardrail), `pnpm typecheck`, `pnpm test` including the UI profile. Tests that select by class name are updated in the same branch.
- Controller and keyboard: the focus ring still shows on every changed button, and spatial navigation reaches every button in the new header and footer.

After the parallel steps are merged, run the full test suite and the measurement page once more on `main`.

## What this plan does not do

- No new colours, fonts, layouts or screens; no third-party component library. That choice can come later and will be easier, because there will be one `Button` and one dialog header to replace instead of eleven.
- Inline styles that position things (charts, HUD placement) stay; only inline styles that set a role's size or colour move to the components.
