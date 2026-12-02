<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0138: Gear Suitability in the Drivetrain Editor

Status: proposed on 2026-12-02. Builds on [ADR 0127](0127-a-drivetrain-editor-inside-the-garage.md) (the drivetrain editor) and [ADR 0128](0128-choosing-the-drivetrain.md) (the choice of the drivetrain).

## Context

The maintainer asked for a redesign of the drivetrain editor with a reference picture: compact settings, the bicycle picture as support rather than the main subject, and four assessments of the chosen gearing with a chart of the steps between the gears. The assessments must use the editor's draft, follow every change at once, keep the mechanical values apart from the rider's, and use neither scores nor fixed FTP thresholds.

## Decision

- **Layout.** The head has Back to the garage, the bicycle's name and the title, and no subtitle; the shell's Close stays. The settings are compact panels on the left: Make and groupset, Gears (without the line that counted the gears and their ratios; chainrings and cassette in smaller pills, so three options fit in one line of each column, as Campagnolo's do) and Shifting mode, which is shown only where the groupset has more than one mode. A mode's meaning is no line below the modes but the tooltip of its button, marked by an info icon in it, so the panel keeps its height. Behind the whole editor lies its own picture of a rear wheel and derailleur (`pictures/drivetrain.jpg`), dark on the left behind the settings; the suitability boxes lie at the foot of the right column, over the picture, so the editor is no taller than its settings. Below 880 px the picture dims and the boxes follow the settings. The footer stays fixed at the foot.
- **The make is a dropdown.** A native select keeps all arrow keys to itself in the shell (`packages/ui-shell/src/keyboard.ts`), which would trap the focus on the ride path (AGENTS.md rule 12). So the make is a button showing the choice (accessible name `Make: Shimano`); Enter opens its options below it as a group of toggles, the arrows move among them, Enter chooses and returns the focus to the button, and Back or a click elsewhere closes them without a change.
- **Four boxes, no heading** (asked for on 2026-12-02, replacing a full-width version with four described scales and a chart, then a panel with a title, the rating's basis and an info icon). Four boxes, 2 × 2, each a short title, its value and a thin scale with its two ends and a lime marker; the assessment, the basis of the value (W/kg, the gear at top speed, the easiest and hardest gear, the largest step) and what the athlete profile lacks are its tooltip. Below 300 px the boxes go to one column. They have nothing to focus.
- **No gear step chart.** The editor shows no chart of the steps; the box Gear steps carries their median, the largest step is on hover.
- **The main garage's picture** fills the right 60 % of the garage from its top to its foot, behind the settings, fading out to the left (from 880 px of the garage's width; below it stays a banner).
- **Values, not scores.** Each scale shows a measured value with its unit; the marker only places it between the scale's two ends (climbing 4–20 %, top speed 40–70 km/h, range 200–550 %, steps 20–6 %). The assessment on hover names the third of the scale the value lies in.
- **Climbing capability** (rider and bicycle): the steepest gradient on which the rider at FTP keeps 70 rpm in the easiest gear: power = v · m · g · (sin θ + Crr cos θ) + ½ ρ CdA v³, with m the rider's weight plus the bicycle's. It needs the FTP and the weight of the chosen athlete profile; without them it says what is missing. W/kg is on hover. 70 rpm is an assumption, named in the info text and on hover.
- **Top speed potential** (gearing): the speed of the hardest gear at 90 rpm, said to be gearing, not a speed the rider is sure to reach.
- **Gear range** (gearing): the hardest ratio in % of the easiest.
- **Gear steps** (gearing): the median step between the drivetrain's distinct gears, easiest first: every chainring with every sprocket, a gear less than 5 % harder than the last gear kept counting once (a 2 × drivetrain's doubled gears). The shifting mode changes nothing, since it only changes the order in which a rider reaches the gears (asked for on 2026-12-02; a first version followed each mode's shift path and the mean of the average and the largest step, so Di2 full synchro's front shift moved the rating). The median is not moved by one large step, and the number of sprockets alone does not make it fine. The largest step is in the tooltip; a step of at least 1.5 times the median counts as unusually large.
- **One model.** The values come from `plugins/ui-garage/suitability.ts`, which builds on `resolveBicycle` of `bicycle.ts`. The physics constants mirror the defaults of `physics-virtual-speed` (2.105 m rolling circumference), `physics-bicycle` (Crr 0.004), `physics-rider` (CdA 0.32 m²), `physics-environment` (1.225 kg/m³) and `physics-powertrain` (lossless), since a UI plugin reads no physics capability.
- The garage now reads the state `athlete.profile` and `data.source` for the chosen profile.

## Consequences

- `garage-gear-suitability.feature` proves the four scales, their values, the basis of the rating, the panel's place over the picture, that they follow the draft but not the shifting mode, the missing FTP and a single-speed. `suitability.test.ts` proves the distinct gears, that the mode changes no value, the steps, the physics and the scales.
- `garage.feature` chooses the make from the dropdown, also with the keyboard alone, finds no subtitle and no count of gears, and no shifting mode for a groupset with one; ADR 0127's subtitle, gear line, mode text and mode panel for every groupset are replaced. It also finds the editor's picture and a mode's meaning as the tooltip of its button.
- If the physics defaults change, the mirrored constants must change with them.
