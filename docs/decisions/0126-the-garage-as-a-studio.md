<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0126: The Garage as a Studio

Status: proposed on 2026-11-29, asked for by the maintainer with a picture of the redesigned garage. Builds on [ADR 0060](0060-equipment-garage-and-the-frozen-bicycle.md) (what the garage keeps) and [ADR 0071](0071-global-screens-in-a-dialog-over-the-page.md) (screens in a dialog).

## Context

The garage was a page of the preview kit in the 960 px dialog: one column of rows and light chips. The maintainer asked for a garage that reads like the bicycle setup of a racing game: the settings on the left, a large bicycle on the right, the look of Kinetic ([ADR 0074](0074-the-kinetic-look.md)). What the garage keeps, and how, stays as it is: every change is kept at once and handed to the next ride, there is no Save.

## Decision

- **Two columns.** The settings (Bicycle, Drivetrain) stand on the left, a photo of a road bicycle in a dark studio on the right. The settings take 1.6 parts of the width, the photo 1; the photo's box reaches 121 px under the settings, where its mask is still transparent, so the back wheel stands about 120 px from the settings (half the first layout's gap, asked for by the maintainer on 2026-11-30). The box takes no pointer input. The photo is decoration (`alt=""`) and carries its credits (`[data-bicycle-picture]`, `[data-credits]`). Below 880 px of the garage's width the picture moves above the settings as a band, and the settings take the whole width.
- **A wider dialog.** A screen marks its page with `data-dialog-wide`; the main screen's dialog is then up to 1040 px wide instead of 960 px (1120 px at first; narrowed by the maintainer on 2026-11-30). Other screens keep 960 px.
- **Volt marks what is on.** The shifting modes are toggles filled volt (`--ridrs-accent`), in the garage's own class (`.ga-option`). Kinetic's light fill of `.pv-chip` stays for the other screens. Cyan stays the focus ring alone, so a toggle that is on never looks focused (AGENTS.md rule 12).
- **The title in the display face.** The garage's title is Chakra Petch, italic and upper case, like a section head, not the solid text face Kinetic gives `.pv-title` in a dialog. It does not use `.pv-title`.
- **The picture is third-party content.** A photo by Valentin Zickner on Unsplash, under the Unsplash License (`plugins/ui-garage/client/assets/pictures/README.md`, NOTICE).
- **The drivetrain in three lines.** Its make and setup (`Shimano Di2 2 × 12`, the specification's name up to its teeth), then the chainrings and the cassette as ranges from the smallest to the largest (`Chainrings: 34–50`, `Cassette: 11–34`). It offers no choice and shows no chevron: the garage has one drivetrain (until [ADR 0127](0127-a-drivetrain-editor-inside-the-garage.md) and [ADR 0128](0128-choosing-the-drivetrain.md)).
- **No start gear to set.** A ride starts in the gear the last ride ended in. The garage's host side follows `drivetrain.gear-changed` and, when a ride finishes, keeps the gear's positions as the document's `startGear` before it hands the bicycle to the next ride. The first ride starts in the default, 34 × 17. The gear enters the next ride as part of the bicycle, an input, so replays and continued rides are unchanged (AGENTS.md rule 13). A ride that is never finished (the machine lost power) leaves the start gear as it was until the continued ride finishes.
- **No Save.** The reference's Save and Cancel are left out: every change is kept at once (ADR 0060).

## Consequences

- `garage.feature` proves the picture and its credits, the three lines of the drivetrain and that there is no Start gear section; the scenarios of keeping a change and of the keyboard path stay unchanged.
- `bicycle.feature` proves that the next ride starts in the gear the last one ended in. Two scenarios change with the rule: a change during a ride now changes the weight only, and the ride after a continued one starts in the gear the continued ride ended in (34 × 17), no longer in the start gear kept before it.
- A second wide screen marks itself with `data-dialog-wide`; nothing else changes in the main screen.
- The garage's toggles look different from the chips of the other screens. Once the volt fill proves itself, `.pv-chip` may follow.
