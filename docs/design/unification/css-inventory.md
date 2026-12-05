<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ridrs UI: CSS inventory for unification (buttons, titles/headers, footers, dialog frames)

Source: main branch, `plugins/ui-*/client/**`, `packages/ui-preview/src/style.ts`, `plugins/ui-main-screen/client/{index,kinetic}.tsx`.
Paths below are abbreviated: `pv:` = `packages/ui-preview/src/style.ts`, otherwise `<plugin>:<file>` under `plugins/<plugin>/client/`.
(inline multi-line `style={{}}` dump: `.../scratchpad/inline.txt`).

Legend: `T` = token (`var(--ridrs-*)`, or a plugin `COLORS.x` const that resolves to a token), `L` = literal.
Token reference (kinetic.tsx:37-55): radius-sm 8 / radius 12 / radius-lg 16 / pill 999; size-label 11 / small 13 / body 15 / title 19 / value 28 / hero 40;
surface #0e1523, surface-raised #17233a, card-quiet = linear-gradient(160deg,#15233b,#0d1626), edge = inset 0 0 0 1px rgb(255 255 255/.12), line = rgb(255 255 255/.14).

Global overrides that change what the plugin rules actually render (kinetic.tsx):
- l.63 `:where(button,input,select,textarea){font-family:inherit}`.
- l.64 `HEAD` = `h1,h2,h3,[class$="-title"],[class*="-title "],[class$="-name"],...` gets `font-family: display !important; italic; uppercase; font-weight: 600 !important`. So every `font-weight: 500` declared on an h1/h2/`*-title` is dead code, except
- l.70 `HERO` (`.rs-title, .pv-hero-text h2, .ms-dialog .pv-title h1`) gets text font, normal, no uppercase, `500 !important`, -.025em, lh 1.05.
- l.74 `.pv-chip[aria-pressed]` re-declares (with !important) exactly what pv:61 already declares (duplicate).
- l.76 tile titles 400/size-title.

Prefix collision: `we-` is used by both `ui-workout-editor/theme.tsx` and `ui-workout-export/theme.tsx`; both define `.we-page` (max-width 900 vs 640) and `.we-page h2`. Whichever sheet is later wins globally.

---

## A) Tables per role

### A1. Buttons

Approx. height in brackets where only padding is given (15 px text, lh ~19 px; + borders).

| file:line | selector | height | padding | font (weight size family) | radius | background / edge | notes |
|---|---|---|---|---|---|---|---|
| pv:54 | `.pv-button, .pv-chip, .pv-icon` | min 40 | 8px 14px | 500 14px T-font-text | T radius (12) | T surface-raised + T edge | gap 8, justify center; shared base |
| pv:58 | `.pv-button:disabled` | | | | | | opacity .45 |
| pv:59 | `.pv-primary` | | | | | T accent, shadow none | color T accent-text |
| pv:60-61 | `.pv-chip` / `[aria-pressed]` | | | | T pill | pressed: T text, shadow none | color accent-text |
| pv:62-63 | `.pv-icon` | 40x40 | 0 | | 12 | | pressed: color T warn |
| pv:131 | `.pv-teaser-tools .pv-icon` | 34x34 | | | 50% L | L rgb(11 18 32/.55), no edge | |
| pv:70, 100 | `.pv-open`, `.pv-teaser-open` | | 0 | inherit | | none | reset/link-like |
| pv:157 | `.pv-back` (+pv-button) | 44 | 0 18 0 14 | 500 14 (from pv-button) | T pill | L rgb(11 18 32/.55) + 1px L rgb(255 255 255/.14) | blur 8 |
| ui-area-me:styles.ts:141 | `.me-button` | min 40 | 0 18px | 600 14px T | T pill (fallback 999) | L #141d2e + T edge | gap 8 |
| ui-area-me:styles.ts:147 | `.me-button:disabled` | | | | | | opacity .4 |
| ui-area-me:styles.ts:148 | `.me-button.me-primary` | | | | | T accent; glow L 0 0 18px rgb(204 255 0/.3) | |
| ui-area-me:styles.ts:150 | `.me-button.me-small` | min 34 | 0 14px | 13px | | | |
| ui-area-me:styles.ts:307 | `.me-ed-zone-actions .me-small` | min 30 | 0 12px | 12.5px L | | | |
| ui-area-me:styles.ts:241 | `.me-ed-head .me-button` | | 0 14 0 10 | | | | |
| ui-area-me:styles.ts:66 | `.me-head-edit` | 40 | 0 16 0 13 | 600 13px/1 T, ls .02em | L 999px | L gradient(#15233b,#0d1626) (= card-quiet value) + L inset edge (= edge value) | |
| ui-area-me:styles.ts:62 | `.me-head-actions > .me-source` | 40 | 0 16px (pr 8 as button) | 500 13px/1.2 | L 999px | same literals as me-head-edit | |
| ui-area-me:styles.ts:243 | `.me-ed-link` | | 0 | inherit, 600 | | none | color T info |
| ui-area-me:styles.ts:127 | `.me-chip` (badge, not button) | min 22 | 0 9px | 600 11px mono, .06em, upper | L 999px | L tinted | status badge |
| ui-area-training:week.tsx:413 | `.tw-nav` | 40x40 | 0 | | T radius | T surface-raised + T edge | identical to pv-icon |
| ui-area-training:week.tsx:438 | `.tw-entry-open` | | 0 | inherit | L 2px | none | |
| ui-briefing:theme.tsx:90 | `.br-button` | (~35) | 8px 14px | inherit(500 16) -> 14px | T radius | L #17233a (= surface-raised value) + 1px L rgb(148 170 205/.25) | gap 12 |
| ui-briefing:theme.tsx:95 | `.br-button:disabled` | | | | | | opacity .5 |
| ui-briefing:theme.tsx:214 | `.br-ready .br-button` | (~28) | 5px 12px | 13px | | | small |
| ui-briefing:theme.tsx:198 | `.br-back` (+br-button) | min 64 (54 at h<=860) | 0 30px | 500 18px | T radius-lg (16) | as br-button | min-w 174, gap 28 |
| ui-briefing:theme.tsx:200 | `.br-primary` (+br-button) | min 64 (54) | 0 32px | 500 22px | T radius-lg | T accent, glow L 0 8px 36px .2 | min-w 276 |
| ui-briefing:theme.tsx:52 | `.br-close` | 50x50 | 0 | | L 50% | L #101c33, no edge | top 18 right 20 |
| ui-briefing:theme.tsx:97 | `.br-change` | min 48 | 0 | inherit 16px | ::after radius-lg | none | text-link row |
| ui-briefing:theme.tsx:110 | `.br-remove` | 44x44 | 0 | | T radius | none, 1px transparent | hover danger |
| ui-briefing:theme.tsx:136 | `.br-filter` (chip) | (~29) | 5px 14px | inherit 13px | T radius-sm (8) | transparent + 1px L rgb(148 170 205/.25) | pressed T text fill |
| ui-briefing:theme.tsx:145 | `.br-item` (list row) | 72 | 8 16 8 8 | inherit | T radius | L #101a2e + 1px L | |
| ui-debriefing:index.tsx:69 | `.db-button` | (~43) | 12px 26px | 500 T size-body(15) T | T radius | T surface-raised + T edge | |
| ui-debriefing:index.tsx:72 | `.db-primary` | | | 600 | | T accent (COLORS.lime), shadow none | |
| ui-debriefing:index.tsx:73 | `.db-save-hero` | min 54 | 15px 40px | 600 18px | | | min-w 280 |
| ui-debriefing:index.tsx:76 | `.db-delete-small` | (~31) | 6px 12px | 13px | | transparent, no edge | color muted |
| ui-debriefing:index.tsx:78 | `.db-button:disabled` | | | | | | opacity .5 |
| ui-debriefing:index.tsx:90 | `.db-option` (choice) | (~39) | 10px 14px | 500 14px T | T radius | T surface-raised + T edge | pressed: inset 2px accent ring; disabled .48 |
| ui-debriefing:ride-menu-style.ts:32 | `.rm-close` | 40x40 | 0 | | L 50% | T card-quiet + T edge | top 0 right 0, icon 18 |
| ui-debriefing:ride-menu-style.ts:57 | `.rm-primary` | min 56 | 0 18px | 700 18px T | T radius | T accent | gap 12 |
| ui-debriefing:ride-menu-style.ts:81 | `.rm-finish` (danger) | min 56 | 0 16px | 600 17px T | T radius | L rgb(255 90 110/.06) + 1px L danger .55 | |
| ui-debriefing:ride-menu-style.ts:75 | `.rm-row` (list button) | min 52 | 0 14 0 16 | 600 17px T | T radius | --rm-panel L + 1px L | |
| ui-garage:index.tsx:115 | `.ga-button` | min 46 | 0 22px | 600 15px T | T pill | L #141d2e + T edge | gap 10 |
| ui-garage:index.tsx:120 | `.ga-button.ga-primary` | | | | | T accent, glow L 0 0 18px .3 | |
| ui-garage:index.tsx:124 | `.ga-crumbs .ga-button` | min 40 | 0 16 0 12 | | | | header back pill |
| ui-garage:index.tsx:205 | `.ga-option` (chip) | min 46 | 0 22px | 500 15px T | T pill | L #141d2e + T edge | pressed: T accent fill, 600, glow .35 |
| ui-garage:index.tsx:159 / 167 | `.ga-editor .ga-option` / gears | min 38 / 34 | 0 16 / 0 11 | 14 / 13px | | | |
| ui-garage:index.tsx:96 | `.ga-step` (stepper) | 46x46 | 0 | 400 24px/1 T | T radius-sm | L gradient(#1b2b47,#101a2c) + T edge | |
| ui-garage:index.tsx:160 | `.ga-editor .ga-step` | 38x38 | | 20px | | | |
| ui-garage:index.tsx:185 | `.ga-select` | min 38 | 0 14 0 16 | 600 14px | T radius-sm | L rgb(255 255 255/.04) + L inset rgb(150 180 230/.28) | |
| ui-main-menu:index.tsx:38 | `.mm-list [data-menu-item]` (nav tab) | (~39) | 10px 16px (8 12 compact) | 500 T body T | T radius | transparent; current T card-quiet + T edge | |
| ui-main-menu:index.tsx:52 | `.mm-footer [data-menu-item]` | 44x44 | 0 | | L 50% | T card-quiet + T edge | |
| ui-main-screen:index.tsx:63 | `.ms-actions [data-action]` | 44x44 | 0 | | L 50% | T card-quiet + T edge | identical to mm-footer |
| ui-main-screen:index.tsx:101 | `.ms-dialog-close` | 40x40 | 0 | | L 50% | T card-quiet + T edge | top 16 right 16 |
| ui-activity-screen:index.tsx:96 | `.as-dialog-close` | 40x40 | 0 | | L 50% | T card-quiet + T edge | copy of ms-dialog-close |
| ui-activity-screen:index.tsx:81 (+inline 41) | `.as-control` | 56x56 (const) | 0 | | 50% inline | T card-quiet + T edge + T shadow | |
| ui-ride-screenshot:index.tsx:69 (inline) | screenshot button | 56x56 | 0 | | 50% | T card-quiet + T edge + T shadow | |
| ui-widget-target-power:index.tsx:90 (inline) | ERG button | 56x56 | 0 | | 50% | card | |
| ui-world-video:index.tsx:523 | `.vw-skip-intro` | 56 | 0 24px | 600 16px T | L 28px (=pill) | T card-quiet + T edge + T shadow | |
| ui-next-ride:index.tsx:112 | `.nr-button` | min 32 | 4px 12px | inherit, T size-label 11px | T pill | none + 1px T line | |
| ui-next-ride:index.tsx:118 | `.nr-start` | min 52 | 0 34px | 600 17px T | T radius | T accent, glow L 0 10px 30px .22 | disabled: surface-raised, no opacity |
| ui-recycle-bin:index.tsx:140 | `.rb-danger` (+pv-button) | | | | | | color T danger |
| ui-ride-recovery:index.tsx:24 | `.rr-button` | (~39) | 10px 20px | 500 T body T | T radius | T surface-raised + T edge | no :disabled rule |
| ui-ride-recovery:index.tsx:26 | `.rr-button.rr-primary` | | | | | T accent, shadow none | |
| ui-search:index.tsx:19 | `.se-results .pv-open` | | 12px 16px | | T radius | T card-quiet + T edge | |
| ui-settings:index.tsx:394 | `.st-tab` | min 44 | 10px 14px | 500 15px T | T radius | transparent; selected T surface-raised + inset 3px accent left | |
| ui-settings:index.tsx:405 | `.st-link` | min 28 | 0 | 500 13px T | | none | muted, underline |
| ui-settings:controller-tab.tsx:55 (inline) | `CAP` key cap (not a button) | 34 | 0 8px | 600 15px | L 17px | T surface-raised + T edge | |
| ui-strava:index.tsx:44 | `.sv-button` | min 28 | 2px 0 | 500 13px T | | none | muted |
| ui-strava:index.tsx:47 | `.sv-button.sv-brand` | (~28) | 6px 12px | 600 | T radius-sm | L Strava orange gradient | brand |
| ui-training-plan:theme.tsx:38 | `.rt-button` | min 28 | 2px 0 | 500 13px T | | none | muted; identical to sv-button |
| ui-training-plan:theme.tsx:41 | `.rt-button.rt-primary` | (~28) | 6px 12px | | T radius-sm | L rgb(255 255 255/.08) + T edge | |
| ui-training-plan:theme.tsx:43 | `.rt-button:disabled` | | | | | | .45 |
| ui-devices:setup.tsx:299 (inline) | `BUTTON` | (~39) | 10px 16px | 500 15px | T radius | T surface-raised + T edge | |
| ui-devices:setup.tsx:524 (inline) | `REMOVE` | | | | | + border red | |
| ui-devices:setup.tsx:1236 (inline) | `.rd-back` | 40x40 | | 22px glyph | L 50% | T surface-raised + T edge | back button that looks like close |
| ui-devices:setup.tsx:1332 (inline) | `.rd-continue` | (~48) | 14px 18px | 500 17px | T radius | T accent | |
| ui-workout-details:theme.tsx:13 | `.wd-back` | (~38) | 8px 18px | inherit (500 15) | T pill | T surface + 1.5px T line | |
| ui-workout-details:theme.tsx:15 | `.wd-ride` (+wd-back) | | | 500 | | T accent | |
| ui-workout-details:theme.tsx:31 | `.wd-step` (list row) | | 8px 12px | inherit | T radius-sm | T surface | current: surface-raised |
| ui-workout-editor:theme.tsx:15 | `.we-button` | min 36 | 6px 16px | inherit (500 15) | T pill | T surface + 1.5px T line | |
| ui-workout-editor:theme.tsx:17 | `.we-button[disabled]` | | | | | | .45 |
| ui-workout-editor:theme.tsx:18 | `.we-primary` | | | | | (no fill) | only color T accent |
| ui-workout-export:theme.tsx:12 | `.we-back` | (~38) | 8px 18px | inherit | T pill | T surface + 1.5px T line | = wd-back |
| ui-workout-export:theme.tsx:33 | `.we-save` | (~39) | 10px 24px | inherit, 500 | T pill | T accent, no border | color T on-accent (others: accent-text) ; disabled .4 |
| ui-workout-import:theme.tsx:18 | `.wi-button` | min 40 | 8px 20px | inherit | T pill | T surface + 1.5px T line | disabled .45 |
| ui-workout-import:theme.tsx:22 | `.wi-primary` | | | | | T accent | |
| ui-widget-workout:index.tsx:284 | `.wk-step` (HUD row, not a button) | min 26 | 2 10 2 13 | 500 13px | | | |

### A2. Titles and header rows

| file:line | selector | size / weight / lh / ls / transform | layout (gap, padding, min-height) | notes |
|---|---|---|---|---|
| pv:12-13 | `.pv-title` / `h1` | 28px, 500 | gap 12 | in dialog = HERO (text font, 500, -.025em, 1.05); on page = outlined 48px |
| pv:170-171 | `.pv-area .pv-title h1` | 500 T size-hero(40)/1.1 | gap 12 14 | |
| pv:19 | `.pv-section > h2` | 18px, 500 | | 500 overridden to 600 by kinetic |
| pv:118 | `.pv-teaser-title` | 500 21px/1.2 | | kinetic forces 400 T size-title(19) |
| pv:163 | `.pv-hero-text h2` | 500 34px/1.15 (24 compact) | | HERO |
| ui-area-me:styles.ts:20 | `.me-head` | | gap 10 20; pad 0 16 14 0; ::after 48x2 accent | space-between |
| ui-area-me:styles.ts:27 | `.me-head h1` | 40px, lh 1, ls .02em (30 compact) | | |
| ui-area-me:styles.ts:238-240 | `.me-ed-head` / `h1` | 26px, lh 1, ls .02em | gap 14, min-h 40, pr 48 | editor dialog title |
| ui-area-me:styles.ts:99-101 | `.me-panel-head` / `h2` | 18px, ls .04em, uppercase | gap 12 | |
| ui-area-me:styles.ts:199-200 | `.me-section-head` / `h2` | 20px, ls .02em | gap 12 | |
| ui-area-me:styles.ts:248 | `.me-ed-section-head` | | gap 10, min-h 24 | |
| ui-area-ride:index.tsx:929 | `.pv-routes .pv-section > h2` | 22px | | |
| ui-area-ride:index.tsx:394 (inline) | quality dialog `h3` | default | margin 0 | |
| ui-briefing:theme.tsx:37 | `.br-header` | | pad 0 90 0 calc(38+22); row height clamp(140, h*.26, 204) | |
| ui-briefing:theme.tsx:47 | `.br-title` | clamp(34px,4.8vh,46px), lh 1, ls -.01em (30 mobile) | ::after 72%x2 gradient | |
| ui-briefing:theme.tsx:121-125 | `.br-select-head` / `.br-select-title` | 22px, lh 1.1 | h 70, pad 12 18, gap 10 24, r 16 16 0 0 | |
| ui-debriefing:index.tsx:59 | `.db-screen h1` | 32px | | |
| ui-debriefing:index.tsx:81 | `.db-section-head` | | gap 12 | |
| ui-debriefing:index.tsx:99 | `.db-confirm-title` | 18px 600 | | |
| ui-debriefing:ride-menu-style.ts:25-30 | `.rm-head` / `h1` | 46px, lh 1, ls .01em (32 compact) | pad 0 56 18 0; ::after 52x3 accent; icon 46 | identical to ga-head |
| ui-debriefing:ride-menu-style.ts:93 | `.rm-panel-title` | italic 700 18px display, ls .02em, upper | gap 10 | |
| ui-debriefing:ride-menu-style.ts:143 | `.rm-choice h2` | italic 700 22px display, upper | | |
| ui-garage:index.tsx:65-73 | `.ga-head` / `h1` | 46px, lh 1, ls .01em (32 compact) | pad 0 56 18 0 (pb 14 in editor); ::after 52x3; icon 46 | |
| ui-garage:index.tsx:86 | `.ga-section > h2` | 20px, ls .02em | | = me-section-head h2 |
| ui-garage:index.tsx:131 / 155 | `.ga-panel > h2` / editor | 18px / 16px, ls .02em | | |
| ui-main-screen:index.tsx:37 | `.ms-header` (top bar) | | min-h 72, pad 12 40, gap 16 | page chrome |
| ui-main-screen:index.tsx:50 | `.ms-head` | | pad page-top 40 0 | page |
| ui-next-ride:index.tsx:76-78 | `.nr-head` / `.nr-title` | 600 12px mono, ls .16em, upper | gap 12 | label style (kinetic LABEL also sets 11px/.12em) |
| ui-recycle-bin:index.tsx:142 | `.rb-head` | | gap 12 | |
| ui-ride-recovery:index.tsx:21 | `.rr-title` | 18px 500 | | |
| ui-settings:index.tsx:390 | `.st-head` (+ `h1` unstyled) | h1 = UA 2em of 15px = 30px | gap 6, pad 28 88 20 40 (16 72 8 16 compact) | |
| ui-devices:setup.tsx:1103 (inline) | `TITLE` h1 | 34px 500, centered | margin 14 0 6 | |
| ui-file-drop:index.tsx:477 | `.fd-head` | | gap 4 | |
| ui-workout-details:theme.tsx:17-18 | `.wd-head` / `.wd-title` | 30px 500 | gap 6 | |
| ui-workout-details:theme.tsx:12 | `.wd-page h2` | 15px muted | | |
| ui-workout-editor:theme.tsx:11-12 | `.we-page h1` / `h2` | 28px 500 / 15px muted | | |
| ui-workout-export:theme.tsx:14 / 11 | `.we-title` / `.we-page h2` | 28px 500 / 15px muted | | |
| ui-workout-import:theme.tsx:12-13, 38 | `.wi-title` / `.wi-page h2` / `.wi-head` | 26px 500 / 15px muted | gap 4 12 | |
| ui-widget-workout:index.tsx:253 | `.wk-heading` (HUD) | 600 15px/1.2, -.015em | | |

Close-button clearance in header rows (padding-right): me-ed-head 48, ga-head 56, rm-head 56, st-head 88, br-header 90, me-head 16 (+ me-top var).

### A3. Footers / action rows

| file:line | selector | gap | padding | other |
|---|---|---|---|---|
| ui-area-me:styles.ts:153 | `.me-foot` | 10 12 | 16 36 20 40 (12 16 16 20 compact) | bg L gradient(rgb(9 13 23/.92), #070a12) |
| ui-garage:index.tsx:142 | `.ga-foot` | 12 | 18 40 24 44 (14 16 18 20 compact) | same L gradient as me-foot |
| ui-briefing:theme.tsx:196 | `.br-footer` | 20 (8 mobile) | 0 38 | row height 102, space-between |
| ui-debriefing:ride-menu-style.ts:79 | `.rm-finish-area` | 10 | pt 14 | border-top 1px T line |
| ui-debriefing:index.tsx:68 | `.db-actions` | 12 | | |
| ui-ride-recovery:index.tsx:23 | `.rr-actions` | 12 | | |
| ui-workout-import:theme.tsx:48 | `.wi-actions` | 12 | | |
| ui-recycle-bin:index.tsx:139 | `.rb-actions` | 8 | | |
| ui-workout-editor:theme.tsx:14 / 48 | `.we-actions` / `.we-foot` | 8 / 8 | - / pt 8 | |
| ui-workout-editor:theme.tsx:13 | `.we-bar` | 12 | | space-between |
| ui-area-me:styles.ts:306 / 59 | `.me-ed-zone-actions` / `.me-head-actions` | 8 / 8 | | |
| ui-strava:index.tsx:43 | `.sv-actions` | 0 12 | pt 4 | identical to rt-actions |
| ui-training-plan:theme.tsx:37 | `.rt-actions` | 0 12 | pt 4 | |
| ui-file-drop:index.tsx:494 | `.fd-foot` | 4 | | centered column |
| ui-devices:setup.tsx:518 (inline) | `ACTIONS` | 8 | | |
| ui-main-screen:index.tsx:49 / ui-main-menu:33 | `.ms-actions` / `.mm-footer` | 10 / 10 | | icon rows |
| ui-widget-workout:index.tsx:335 | `.wk-foot` | 10 | 6 0 0 | HUD |

### A4. Dialog frames (and the page roots that sit in them)

| file:line | selector | width / max | height | padding | radius | border / shadow / bg |
|---|---|---|---|---|---|---|
| ui-main-screen:index.tsx:82 | `.ms-dialog` (backdrop) | | | 40 (0 compact) | | L rgb(4 8 16/.66), blur 6 |
| ui-main-screen:index.tsx:85 | `.ms-dialog-panel` | min(960,100%) | max 100% | 0 | T radius-lg | 1px T line; T edge + L 0 24px 64px .5; T bg |
| ui-main-screen:index.tsx:89/92/96 | wide / narrow / fixed | 1040 / 880 / 1120 | - / 820 / 760 | | | |
| ui-activity-screen:index.tsx:87-91 | `.as-dialog` / `-panel` | min(1400,100%) | min(880,100%) | 40 backdrop | T radius-lg | copy of ms-dialog look |
| ui-briefing:theme.tsx:17, 25 | `.br-stage` / `.br-dialog` | min(1328,100%) | min(782, 100vh-top-24) | stage: top 40 24; blur 8 | T radius-lg | 1px L rgb(148 170 205/.42); L 0 24px 80px .6; L #0a101c + radial |
| ui-area-ride:index.tsx:354 (inline) | `DIALOG` (quality) | min 320, max min(560,90vw) | | 24 | T radius-lg | T edge, T surface; backdrop L rgb(5 9 16/.7), no blur |
| ui-recycle-bin:index.tsx:143 | `.rb-ask` (inline alertdialog) | | | 16 | T radius | 1px T danger; T card-quiet |
| ui-debriefing:index.tsx:97 | `.db-confirm` (inline confirm) | | | 16 18 | T radius-lg | T card + T edge |
| ui-file-drop:index.tsx:471 | `.fd-frame` | inset 16 | | 24 | T radius-lg | 2px dashed T line |
| content roots in ms-dialog: | | | | | | |
| pv:9 | `.pv-page` | | | 24 40 40 (16 compact) | | |
| ui-area-me:styles.ts:7 | `.me-page` | | | 30 36 34 40 (18 16 24 20) | | |
| ui-garage:index.tsx:54 | `.ga-garage` | | | 36 40 36 44 (20 16 24 20) | | |
| ui-settings:index.tsx:390/408 | `.st-head` + `.st-panel` | | | 28 88 20 40 / 6 40 40 24 | | |
| ui-debriefing:ride-menu-style.ts:9 | `.rm` | | | 24 28 24 36 | | |
| ui-debriefing:index.tsx:56 | `.db-screen` | max 640 | | 40 24 | | |
| ui-workout-details:theme.tsx:10 | `.wd-page` | max 760 | | 24 | | |
| ui-workout-editor:theme.tsx:9 | `.we-page` | max 900 | | 24 | | |
| ui-workout-export:theme.tsx:9 | `.we-page` (same class!) | max 640 | | 24 | | |
| ui-workout-import:theme.tsx:10 | `.wi-page` | max 820 | | 24 | | |
| ui-devices:setup.tsx:1194 (inline) | setup `main` / inner | max 600 | | 32 16 | | |
| inner panels: ui-garage:129 `.ga-panel` 20 22 / r16; ui-garage:153 editor 16 18 / r12; ui-debriefing:ride-menu-style:91 `.rm-panel` 14 18 / r16; ui-briefing `.br-section` r16 | | | | | | |

---

## B) Clusters of near-duplicates, and C) canonical value set + outliers

### 1. Primary action (filled volt)
- pv-primary 40 / r12 / 500 14 (pv:54/59)
- rr-primary ~39 / r12 / 500 15 (ui-ride-recovery:24/26)
- db-primary ~43 / r12 / 600 15 (ui-debriefing:index:69/72)
- me-primary 40 / pill / 600 14 + glow (ui-area-me:141/148)
- ga-primary 46 / pill / 600 15 + glow (ui-garage:115/120)
- wi-primary 40 / pill / 500 15 + 1.5px line border (ui-workout-import:18/22)
- we-save ~39 / pill / 500 15, color on-accent (ui-workout-export:33)
- wd-ride ~38 / pill / 500 15 + 1.5px border (ui-workout-details:13/15)
- we-primary (editor) is NOT filled, only accent text (ui-workout-editor:18)
C: canonical = min-height 40, T radius (12), 500, T size-body 15, T accent bg, accent-text, no glow, no border (pv/rr/db family; pv is the shared component).
Outliers: pill radius (me, ga, wi, we-save, wd-ride), 600 weight (me, ga, db), 14px (pv, me), 46px (ga), glow (me, ga), we-primary unfilled, we-save color token on-accent.
Note the split is about 50/50 r12 vs pill; pv-button (most uses, ~30) is r12.

### 2. Hero / CTA primary (large)
- nr-start 52 / r12 / 600 17 / glow 10-30 .22 (ui-next-ride:118)
- rm-primary 56 / r12 / 700 18 (ui-debriefing:ride-menu-style:57)
- db-save-hero 54 / r12 / 600 18 (ui-debriefing:index:73)
- rd-continue ~48 / r12 / 500 17 (inline, ui-devices:setup:1332)
- br-primary 64 (54) / r16 / 500 22 / glow 8-36 .2 (ui-briefing:200)
C: canonical = ~54-56 / r12 / 600 / 17-18px. Outliers: br-primary (64, r16, 22px, 500), rd-continue (48, 500), rm-primary 700.

### 3. Secondary / neutral button
- pv-button 40 / r12 / 500 14 / surface-raised + edge
- rr-button ~39 / r12 / 500 15 / same
- db-button ~43 / r12 / 500 15 / same
- devices BUTTON ~39 / r12 / 500 15 / same (inline)
- br-button ~35 / r12 / 500 14 / L #17233a + 1px L border
- me-button 40 / pill / 600 14 / L #141d2e + edge
- ga-button 46 / pill / 600 15 / L #141d2e + edge
- we-button 36 / pill / 15 / T surface + 1.5px line
- wi-button 40 / pill / 15 / T surface + 1.5px line
- wd-back, we-back ~38 / pill / 15 / T surface + 1.5px line
C: canonical = 40 / T radius / 500 15 / T surface-raised + T edge (pv, rr, db, devices). Three other "families": me+ga (pill, #141d2e literal, 600), workout pages we/wi/wd (pill, surface, 1.5px border), briefing (literal #17233a + 1px border).
Disabled opacity: .45 (pv, rt, we, wi) canonical; .4 (me, we-save), .5 (br, db), .48 (db-option), none (rr), nr-start swaps colors.

### 4. Small / compact button
- me-small 34 / pill / 13 (ui-area-me:150); me-ed-zone small 30 / 12.5
- br-ready .br-button ~28 / r12 / 13 (ui-briefing:214)
- db-delete-small ~31 / r12 / 13 transparent (ui-debriefing:76)
- rt-primary ~28 / r8 / 13 (ui-training-plan:41)
- sv-brand ~28 / r8 / 600 13 (ui-strava:47)
- nr-button 32 / pill / 11 + 1px line (ui-next-ride:112)
C: canonical = ~28-32 / 13px (T size-small) / padding 6x12. Outliers: nr-button 11px, me-ed small 12.5px (only non-integer size), radius r8 vs r12 vs pill.

### 5. Text link button
- st-link 28 / 0 / 500 13 muted, underline (ui-settings:405)
- sv-button 28 / 2px 0 / 500 13 muted (ui-strava:44)
- rt-button 28 / 2px 0 / 500 13 muted (ui-training-plan:38) - identical to sv-button
- me-ed-link inherit / 600 / info color (ui-area-me:243)
- br-change 48 / inherit 16 muted (ui-briefing:97)
C: canonical = min-height 28, 500 13px, T text-muted. Outliers: me-ed-link (600, info color), br-change (16px, row-sized).

### 6. Close button (dialog)
- ms-dialog-close 40 / 50% / card-quiet + edge, top 16 right 16 (ui-main-screen:101)
- as-dialog-close identical copy (ui-activity-screen:96)
- rm-close 40 / 50% / card-quiet + edge, top 0 right 0 (ui-debriefing:ride-menu-style:32)
- br-close 50 / 50% / L #101c33, no edge, top 18 right 20 (ui-briefing:52)
- rd-back 40 / 50% / surface-raised + edge, 22px glyph (inline, ui-devices:setup:1236)
C: canonical = 40 / 50% / T card-quiet + T edge. Outliers: br-close (50px, literal bg, no edge), rd-back (surface-raised bg). Clearance for it in headers varies 48 / 56 / 88 / 90.

### 7. Icon button (round / square)
- Round 44: ms-actions [data-action] and mm-footer [data-menu-item] - identical (card-quiet + edge)
- Round 56: as-control, ride-screenshot, widget ERG (inline), card-quiet + edge + shadow - consistent
- Square 40 r12: pv-icon and tw-nav - identical (surface-raised + edge)
- Outliers: pv-teaser-tools .pv-icon 34 round translucent; br-remove 44 r12 transparent; ga-step 46 r8 gradient literal (a stepper).
C: three intended sizes (40 square, 44 round chrome, 56 round ride). Only pv-icon/tw-nav are a true duplicate pair to merge.

### 8. Header pill / back button
- me-head-edit 40 / pill / 600 13/1, ls .02em, literal card-quiet + literal edge (ui-area-me:66)
- me-source 40 / pill / 500 13 (ui-area-me:62)
- ga-crumbs .ga-button 40 / pill / 600 15 / #141d2e (ui-garage:124)
- pv-back 44 / pill / 500 14 / translucent + 1px L (pv:157)
- wd-back, we-back ~38 / pill / 500 15 / surface + 1.5px line
C: canonical = 40 / pill. Font varies 13/14/15 and fill four ways. me-head-edit uses literal copies of card-quiet and edge (swap for tokens).

### 9. Chip / toggle option
- pv-chip 40 / pill / 500 14, pressed = text fill (pv:54/60/61, plus duplicate !important in kinetic:74)
- br-filter ~29 / r8 / 13, 1px border, pressed = text fill (ui-briefing:136/140)
- ga-option 46 / pill / 500 15 #141d2e, pressed = accent fill + 600 + glow (ui-garage:205/208); 38/14 and 34/13 in editor
- db-option ~39 / r12 / 500 14, pressed = 2px accent inset ring (ui-debriefing:90/94)
C: canonical = pill, 500 14-15, pressed = T text fill + accent-text (pv-chip, br-filter; kinetic comment says "never cyan"). Outliers: ga-option pressed is volt + glow, db-option pressed is volt ring; br-filter r8.

### 10. Tab / nav item
- st-tab min 44 / 10 14 / r12 / 500 15, selected surface-raised + inset 3px accent left (ui-settings:394/397)
- mm-list [data-menu-item] ~39 / 10 16 / r12 / 500 15 (T body), current card-quiet + edge, accent underline (ui-main-menu:38/44)
C: same metrics (r12, 500 15, ~10px vertical padding); differ in min-height (44 vs none), horizontal padding (14 vs 16), selected treatment.

### 11. Stepper
- ga-step 46 / r8 / 400 24, editor 38 / 20 (ui-garage:96/160). Only one implementation; no near-duplicate.

### 12. Danger button
- rm-finish 56 / r12 / 600 17, outlined danger tint (ui-debriefing:ride-menu-style:81)
- rb-danger = pv-button + danger color (ui-recycle-bin:140); db-delete = db-button + danger color (ui-debriefing:74)
- devices REMOVE = BUTTON + red border + red color (inline)
C: canonical = secondary button + T danger text. Outliers: rm-finish (tinted bg + border), devices REMOVE (border).

### 13. Dialog title (h1)
- 28px 500: pv-title h1 (HERO in dialog), we-page h1 (editor), we-title (export)
- 26px: wi-title, me-ed-head h1 (lh 1, .02em)
- 30px: wd-title; st-head h1 (unstyled, UA 2em)
- 32px: db-screen h1
- 34px: devices TITLE (inline, centered)
- 40px: me-head h1 (lh 1, .02em; 30 compact)
- 46px: ga-head h1 and rm-head h1 (identical, 32 compact); br-title clamp(34-46)
C: two tiers. "Simple dialog" = 28px (most common, 3 uses); "branded area dialog" = 46/32 (ga, rm; Me 40/30 is the outlier). Outliers: 26, 30, 32, 34. kinetic HEAD forces 600 + display italic uppercase on all but pv-title-in-dialog, so the declared 500 in wd/we/wi/devices is dead and those titles render differently from pv-title dialogs (text font, 500).

### 14. Section title (h2)
- 18px: pv-section h2 (500), me-panel-head h2 (.04em upper), ga-panel h2 (.02em), db-confirm-title (600), rr-title (500), rm-panel-title (italic 700 display)
- 20px .02em: me-section-head h2, ga-section h2 (identical pair)
- 22px: br-select-title, rm-choice h2, pv-routes h2
- 16px: ga-editor panel h2
- 15px muted: wd/we(x2)/wi page h2 (three identical copies)
C: canonical = 18px; letter-spacing .02em. Outliers: me-panel-head .04em, rm-panel-title 700 (explicit, others get 600 from kinetic), 15px muted workout family.

### 15. Header row
- ga-head and rm-head: pad 0 56 18 0, ::after 52x3 accent, icon 46 (identical)
- me-head: pad 0 16 14 0, ::after 48x2 accent
- me-ed-head: gap 14, min-h 40, pr 48
- st-head: gap 6, pad 28 88 20 40
- br-header: pad 0 90 0 60; title underline 72%x2 gradient
- section-head rows (me-section-head, me-panel-head, db-section-head, nr-head, rb-head): space-between, gap 12 - consistent
- small heads: wd-head gap 6, wi-head gap 4 12, fd-head gap 4, pv-title gap 12
C: canonical = ga/rm (pb 18, ::after 52x3, pr 56). Outlier me-head (48x2 underline, pb 14). Section-head row gap 12 is already uniform.

### 16. Footer / action row
- me-foot (gap 10 12, pad 16 36 20 40) vs ga-foot (gap 12, pad 18 40 24 44): same literal gradient, slightly different padding (mirrors their page padding)
- action rows gap 12: db-actions, rr-actions, wi-actions, we-bar
- gap 8: rb-actions, we-actions, we-foot, me-ed-zone-actions, devices ACTIONS
- gap 0 12 + pt 4: sv-actions, rt-actions (identical pair)
- br-footer gap 20 pad 0 38; rm-finish-area gap 10 + border-top
C: canonical = gap 12 (T gap-sm is 8, T gap 16: no token for 12). Outliers: 8-gap rows, br-footer 20, rm 10, me-foot 10/12.

### 17. Dialog frame
- ms-dialog-panel and as-dialog-panel: same look (1px line, r16, bg, edge + 0 24 64 .5, backdrop .66 blur 6), widths 960/1040/880/1120 vs 1400x880
- br-dialog: 1328 x 782, r16, 1px L rgb(148 170 205/.42), L 0 24 80 .6, L #0a101c, blur 8
- area-ride quality DIALOG (inline): max 560, pad 24, r16, surface + edge, no border, backdrop .7 no blur
- inline confirms: db-confirm pad 16 18 r16 card; rb-ask pad 16 r12 card-quiet + danger border
- content padding inside ms-dialog: pv-page 24 40 40; me-page 30 36 34 40; ga-garage 36 40 36 44; rm 24 28 24 36; st 28 40; wd/we/wi 24 (max 640-900); db-screen 40 24; devices 32 16
C: canonical frame = ms-dialog-panel (r16 T radius-lg, 1px T line, T edge + 0 24 64 .5). Outliers: br-dialog (literal border/bg/shadow), quality DIALOG (no border, own backdrop). Content padding has no shared value: about 24-36 top, 36-44 left; pv-page 24/40 is the shared baseline. Inline confirm boxes: 16 / r12 vs 16 18 / r16.

### Literal-vs-token hot spots
- `#141d2e` (me-button, ga-button, ga-option): no token; nearest is surface-raised #17233a or surface #0e1523.
- `#17233a` literal in br-button / br-filter hover = T surface-raised.
- me-head-edit / me-source: literal gradient and inset edge = T card-quiet / T edge.
- 999px literal (me-chip, me-head-edit, me-source), 28px (vw-skip-intro), 17px (CAP), 50% (all round buttons) instead of T pill.
- Glows: rgb(204 255 0) at .3/.35/.2/.22/.45 with different blur (18, 36, 30): no token.
- 12px gap and 12.5px font have no token.
