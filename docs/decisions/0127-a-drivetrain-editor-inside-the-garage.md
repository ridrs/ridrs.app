<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0127: A Drivetrain Editor Inside the Garage

Status: accepted on 2026-12-01 by the maintainer, who had asked for it on 2026-11-30 with a picture of a drivetrain editor. Builds on [ADR 0060](0060-equipment-garage-and-the-frozen-bicycle.md), [ADR 0126](0126-the-garage-as-a-studio.md) and brief 19, recorded as [ADR 0128](0128-choosing-the-drivetrain.md) (the choice of the drivetrain).

## Context

Brief 19 put the make, the groupset, its chainrings and cassette and the shifting mode into the garage, beside the name and the weight. The garage grew long, and choosing a drivetrain is a task of its own. The maintainer asked for the garage to sum up the drivetrain in a card and for the choice to move to an editor of its own, with Reset to default, Cancel and Save changes.

## Decision

- **The garage sums up the drivetrain.** The section Drivetrain holds one card: the make and setup (`Shimano Di2 2 × 12`), the chainrings and the cassette as ranges (`Chainrings: 34–50`, `Cassette: 11–34`; a single-speed: `Chainring: 48`, `Cog: 17`) and the shifting mode in cyan (none on a single-speed). Its button Edit (accessible name "Edit the drivetrain") opens the editor; the whole card does for the pointer.
- **The editor is a page inside the garage**, not a screen of its own: the garage's dialog shows it in place of the garage. Its head has Back to the garage, the bicycle's name and the title Drivetrain editor; the shell's Close still closes the garage. Three panels follow: Make and groupset, Gears (chainrings and cassette side by side, or a single-speed's chainring and cog as steppers, and the number of gears with their range of ratios), Shifting mode (only the groupset's modes, with the text that explains the chosen one; none on a single-speed). Only the options of the groupset's specification file are offered, so no combination it lacks can be chosen.
- **A draft, kept only by Save changes.** This departs from ADR 0060's "every change at once" for the drivetrain alone; the name and the weight are still kept at once. Save changes keeps the draft's groupset, chainrings, cassette and mode; the draft's start gear (moved to the nearest ratio, brief 19 G8) only where the teeth changed, so a gear kept by a ride that finished meanwhile stays. Cancel and Back to the garage throw the draft away. Reset to default sets the draft to the default drivetrain (Shimano Di2 2 × 12, 50-34, 11-34, manual) and keeps nothing.
- **Back** leaves an unchanged editor for the garage, with the focus on Edit. Back from a changed draft throws nothing away: it moves the focus to Save changes, as in Me (ADR 0078); Cancel is next to it.
- **One bicycle.** The garage keeps one bicycle (ADR 0060), so the editor has no bicycle sidebar; it shows the name of the one it edits.
- **The picture comes close.** The editor shows the garage's photo scaled to its drivetrain. Below 880 px of the garage's width it is left out, so the controls take the whole width; the page scrolls, and the footer stays at its foot.
- **Icons.** Lucide's `pencil`, `rotate-ccw` and `arrow-left` (ISC) join the garage's icons. No groupset maker's logo is shown.

## Consequences

- `garage.feature` proves the card, the editor and its Back, that the draft is kept only by Save changes and thrown away by Cancel, that Back from a changed draft goes to Save changes, that Reset to default keeps the name and the weight, and the keyboard path through the editor. The scenarios of choosing the make, the groupset, the teeth and a single-speed run in the editor and end with Save changes.
- A change of the make or the teeth no longer reaches the next ride before Save changes.
