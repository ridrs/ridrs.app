<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# UI unification: one size per role (2026-12-05)

**Not a redesign.** The design language of [`../unified/`](../unified/README.md) stays. This removes the near-duplicates that independent rework left behind: buttons, dialog headers and footers that are almost the same but differ by a few pixels, a radius or a font weight.

**Rule for picking the value:** the value most screens already use wins; where there is a token, the token wins; a new value only where none exists (spacing).

Sources: the rendered app on `main` a7d87ef4 (browser at 1440×900, every dialog reachable without a ride) and the CSS of all `ui-*` plugins ([`css-inventory.md`](css-inventory.md), with file and line per rule).

## 1. What the same dialog looks like today

| Dialog | Frame | Close | Title (h1) | Header padding | Footer | Primary button |
|---|---|---|---|---|---|---|
| Search | ms-dialog 960 | 40 | 40 px, text face, sentence case | 33 / 41 | none | none |
| Devices | ms-dialog 960 | 40 | 34 px caps, centred, icon above | inline | no bar, one full-width button | 50 h, r12, 17 px |
| Settings | ms-dialog 1120 | 40 | 28 px, text face, sentence case | 28 88 20 40 | none | none |
| Garage | ms-dialog 1040 | 40 | 46 px caps, icon, accent bar | 0 56 18 0 | none | 46 h, pill, 15/600 |
| Drivetrain editor | ms-dialog 1040 | 40 | 46 px caps | as Garage | 18 40 24 44, gap 12 | 46 h, pill, 15/600 |
| Me | ms-dialog 880 | 40 | 40 px caps, accent bar 48×2 | own | none | none |
| Edit profile | ms-dialog 880 | 40 | 26 px caps | own | 16 36 20 40, gap 10/12 | 40 h, pill, 14/600 |
| Before you ride | **own frame** 1328 | **50** | 43.2 px caps | 0 90 0 60 | 0 38, gap 20, 102 high | **64 h, r16, 22 px** |
| Route detail (page) | page | | | | | 40 h, r12, 14/500 |
| New workout (page) | page | | 28 px | | | 36 h, pill, **not filled** |

Drivetrain editor and Edit profile are the clearest case: the same layout (back pill, title, footer with Reset left and Cancel + Save right), built twice with different numbers.

Two global rules change what the plugin CSS renders: `kinetic.tsx` forces display face, italic, caps and weight 600 on every `h1–h3` and `*-title`, except `.ms-dialog .pv-title h1` (Search, Settings), which gets the text face. That is why two dialog title styles exist.

## 1a. After the migration (steps 0–6, measured 2026-12-05)

Measured on the audit page (`apps/native/ui-audit.html`, `ridrsAudit.measure()`), branch `feat/ui-unification-closeout`. Every frame is `pv-dialog-frame` (r16), every close the 40 px `pv-dialog-close` 16 px from the corner (17 with the frame's border).

| Dialog | Title (h1) | Header | Footer | Primary button |
|---|---|---|---|---|
| Search | 40 px caps | `DialogHeader` | none | none |
| Devices | 40 px caps, centred, icon above (kept) | own, centred | no bar | 56, r12, 17 / 500 |
| Settings | 40 px caps | `DialogHeader` | none | none |
| Settings › Licenses | 28 px caps | `DialogHeader sub`, `BackPill` | none | none |
| Garage | 40 px caps | `DialogHeader` | none | none |
| Drivetrain editor | 28 px caps | `DialogHeader sub`, `BackPill` | 16 40 20, gap 12 | 40, r12, 15 / 500 |
| Me | 40 px caps over its picture (kept), bar 52×3 | own | none | none |
| Edit profile | 28 px caps | `DialogHeader sub`, `BackPill` | 16 40 20, gap 12 | 40, r12, 15 / 500 |
| Import workouts | 40 px caps | `DialogHeader` | 16 40 20, gap 12 | 40, r12, 15 / 500 |
| Before you ride | 40 px caps (step 1) | `DialogHeader` | 16 40 20, gap 12 | 56, r12, 17 / 500 |
| Ride menu | 40 px caps | own grid (kept) | none | 56, r12, 17 / 500; Finish the lg danger |

The workout editor (ADR 0151) takes its buttons from `buttonClass` and its radii from the tokens; its role rules are 0. Not yet: the workout details, which wait for their reading view. The ride menu, the debriefing and the ride recovery were checked by the scenarios, not seen: a ride does not start on the audit page.

**No curved left accents.** Avoid a coloured strip that wraps around the left corners of a rounded box. Use a tint or a uniform contour. Straight lines such as the bars beside workout steps are fine. The [UI check](../../../scripts/check-ui-values.ts) scans CSS and inline styles across apps, packages, plugins and web pages before processing `--update`. The [rule](../../decisions/0264-no-side-accents.md) has no baseline allowance.

**Guardrail:** `pnpm check:ui-values` (part of `pnpm lint`) counts, besides the literal colours, font sizes and radii, the **role rules**: a plugin rule whose selector ends in its own button, close, dialog frame or dialog footer class and sets a height, padding, radius or font in px. The baseline is 0 for every plugin but the two that wait; any new one fails lint.

## 2. Proposed canonical values

### Dialog

| Part | Value | Today's majority / source |
|---|---|---|
| Frame | `ms-dialog-panel`: r16, 1 px line, edge, shadow `0 24px 64px .5`, backdrop .66 blur 6 | 6 of 7 dialogs; Before you ride and the ride-quality dialog move onto it |
| Close | 40 px round, card-quiet + edge, 16 px from top and right | `ms-dialog-close`; `br-close` (50) goes |
| Content inset | 40 px left/right | 36–44 today |
| Header | top 32, bottom 18, right padding 72 (clears the close) | 48 / 56 / 88 / 90 today |
| Title | **40 px** (`--ridrs-size-hero`) display caps for a dialog; **28 px** (`--ridrs-size-value`) for a sub-view or editor inside it | 26, 28, 30, 32, 34, 40, 43.2, 46 today |
| Header accent bar | 52×3 accent | ga-head = rm-head; me-head (48×2) is the outlier |
| Footer | border-top 1 px line, padding 16 40 20, gap 12; tertiary (Reset) left, Cancel then primary right | db, rr, wi, we-bar use gap 12 |

### Buttons

| Role | Height | Radius | Type | Fill |
|---|---|---|---|---|
| Primary | 40 | 12 | 15 / 500 | accent (volt), no glow |
| Secondary | 40 | 12 | 15 / 500 | surface-raised + edge |
| Hero (one per screen: Start, Confirm, Continue) | 56 | 12 | 17 / 500 | accent |
| Small | 32 | 12 | 13 / 500 | as its role |
| Danger | as secondary | | | danger text colour |
| Text link | min 28 | | 13 / 500 | muted text |
| Icon | 40 square r12 (in content), 44 round (top bar), 56 round (ride) | | | three sizes kept on purpose |
| Back / header pill | 40 | pill | 14 / 500 | card-quiet + edge |
| Chip / filter | 40 | pill | 14 / 500 | pressed = light fill |
| Disabled | opacity .45 | | | |

Weight 600 on text-face buttons goes: only 500 of the text face is loaded, so `font-synthesis: none` already renders it as 500. Removing it changes nothing visible but stops the drift.

### New tokens (only what is missing)

- Spacing: `--ridrs-space-1…6` = 4, 8, 12, 16, 24, 40. Gap 12 and inset 40 have no token today.
- Button heights: `--ridrs-control` 40, `--ridrs-control-sm` 32, `--ridrs-control-lg` 56.
- `#141d2e` (me/ga buttons) has no token; it goes to `--ridrs-surface-raised`.

## 3. Decisions (all taken 2026-12-05)

1. **Secondary buttons: r12 or pill?** Decided 2026-12-05: **r12**. The pill buttons in me, ga, wi, we and wd become r12, as `pv-button` and the 2026-11-15 rule ("a button is a 12 px raised surface"). Pills stay for chips and the header back pill.
2. **Search and Settings titles:** decided 2026-12-05: **caps display** like every other dialog; the `HERO` exception in `kinetic.tsx` goes.
3. **Garage title:** decided 2026-12-05: **40 px** like Me (and the Drivetrain editor, which shares its style).
4. **Selected chip in the drivetrain editor:** decided 2026-12-05: **light fill** like every other chip, no volt, no glow.

## 4. Smaller cleanups found on the way

- Exact copies: `pv-icon` = `tw-nav`, `ms-actions` = `mm-footer`, `sv-button` = `rt-button`, `sv-actions` = `rt-actions`, `as-dialog-*` = `ms-dialog-*`.
- `ui-workout-editor` and `ui-workout-export` both use the `we-` prefix and both define `.we-page` (900 vs 640 max width).
- `we-primary` (workout editor Save) is not filled; every other primary is.
- `kinetic.tsx` repeats the `.pv-chip[aria-pressed]` rule from `ui-preview` with `!important`.

## 5. Not covered yet

Debriefing, ride recovery, the ride HUD and the ride-quality dialog need a ride and were only read from the CSS, not rendered. Plugins that need Tauri (file pickers, screenshots) were off.

**How to re-run the rendered measurement:** a temporary page next to `apps/native/index.html` that calls `startRidrsApp` with the bundled plugins minus `*-tauri` and `data-picture-webview`, served by `native-web-dev`; then read computed styles of `.ms-dialog-panel`, its `h1`, header, footer and buttons.

Next: [`migration-plan.md`](migration-plan.md).
