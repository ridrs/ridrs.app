<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# A Garage With Real Drivetrains

## What Riders Get

- **The bicycle counts.** Its weight changes the climb, and its drivetrain gives the virtual gears: real chainrings and cassettes, not a table of 24 numbers.
- **Eight groupset families,** each with the chainrings and cassettes it is sold with:
  - Shimano Di2 2 × 12 and GRX Di2 1 × 12;
  - SRAM AXS 2 × 12, XPLR AXS 1 × 13 and Eagle AXS 1 × 12;
  - Campagnolo Super Record Wireless 2 × 12 and Ekar 1 × 13;
  - a single-speed with any chainring and cog.
- **Shifting the way the groupset shifts.** Di2 with manual, semi-synchro and full synchro; SRAM AXS with its paddles, both together for the front; holding a button shifts on, as on the real bicycle.
- **An honest look at the gearing.** The drivetrain editor shows four values for the chosen setup and the rider: how steep a climb the easiest gear allows at FTP, the top speed of the hardest gear at 90 rpm, the range and the median step between gears.
- **A ride starts in the gear the last one ended in.**

## Why It Is Hard

- **The garage is app state, the bicycle is part of the ride.** A rider may change the bicycle during the week; a ride recorded on Monday must still replay with Monday's bicycle.
- **Shift logic is specific.** Full synchro on a Di2 switches chainrings at certain sprockets and compensates the rear; an AXS paddle must wait 75 ms to know whether the other paddle joins for a front shift. Getting this wrong makes virtual shifting feel foreign.
- **Manufacturers do not publish everything.** Some shift points, multi-shift delays and intervals are nowhere in the sources.
- **Held buttons and replay.** A held shift button repeats on a timer, and the replay must shift at exactly the same times.
- **A gearing chart says little to a rider.** Scores and fixed FTP thresholds pretend to know more than they do.

## How ridrs Solves It

**The bicycle enters a ride as an input and is frozen** ([ADR 0060](../decisions/0060-equipment-garage-and-the-frozen-bicycle.md)):
- The garage hands the bicycle to the core as `equipment.bicycle-changed`, with its teeth and shift map themselves, so a later change to a specification file never changes a recorded ride.
- When a ride starts, `activity-session` freezes the bicycle for that session. `physics-bicycle` takes its mass, and `control-virtual-gears` its drivetrain.
- The recording keeps the latest bicycle from the pre-roll. A replay leaves the garage out and injects the recorded bicycle ([every ride replays identically](deterministic-replay.md)).
- The gear a ride ended in becomes the next ride's start gear, handed over as part of the bicycle, so replays and continued rides stay unchanged ([ADR 0126](../decisions/0126-the-garage-as-a-studio.md)).

**One specification file per groupset family, with its sources** ([ADR 0128](../decisions/0128-choosing-the-drivetrain.md)):
- Each file names the make, the chainring and cassette options with a default each, and the shifting system with its values.
- Values the sources do not give ship as assumptions, each marked `ASSUMPTION:` with its reasoning, so nobody mistakes them for facts.
- The facts are written in ridrs' own words with their sources. Makes are named only to describe them; no logo is shown.

**Shifting as pure functions** (`plugins/control-virtual-gears/drivetrain.ts`, `controls.ts`):
- Each shifting system (`shimano-di2`, `sram-axs`, `campagnolo-wireless`, `campagnolo-mechanical`, `none`) maps a control and a direction to the next gear.
- Every wait, from the AXS paddle window to the multi-shift delay and interval, is a task of the logical clock, so a replay shifts at the same times.
- A press before a ride shifts nothing in it.

**The editor works on a draft** ([ADR 0127](../decisions/0127-a-drivetrain-editor-inside-the-garage.md)): name and weight are kept at once, but a drivetrain change is kept only by Save changes. Back from a changed draft moves the focus to Save changes instead of throwing it away.

**Values, not scores** ([ADR 0138](../decisions/0138-gear-suitability-in-the-drivetrain-editor.md)):
- Every box shows a measured value with its unit; a marker only places it between two ends.
- **Climbing capability** solves `P = v · m · g · (sin θ + Crr · cos θ) + ½ · ρ · CdA · v³` for the steepest gradient at FTP and 70 rpm in the easiest gear, with the weight of the chosen athlete profile. Without an FTP or a weight, it says what is missing.
- The constants are those of the physics plugins, so the editor and the ride agree.

## Measured

- **Scenarios** for the bicycle and every drivetrain: 36 scenarios and outlines in `tests/features/equipment/` (`bicycle.feature`, `drivetrains.feature`), including the Di2 full-synchro shift points (34 × 17 → 50 × 21 and 50 × 30 → 34 × 24 on 50-34 / 11-34), AXS front shifts by both paddles, and multi-shift.
- **Replay:** a replay uses the recorded bicycle whatever the garage holds now; rides with held buttons and with AXS paddles replay identically; a continued ride keeps its frozen bicycle.

## Try It

In the native app: Garage in the menu. Edit the drivetrain, choose a make and a groupset, and watch the four values follow. On the next ride, the gear widget shows the gear as front × rear and its teeth.

## Further

- Architecture: [trainer control](../architecture/trainer-control.md); the trainer side: [the trainer follows the road](trainer-control.md).
- Decisions:
  - [ADR 0060](../decisions/0060-equipment-garage-and-the-frozen-bicycle.md): the garage and the frozen bicycle;
  - [ADR 0126](../decisions/0126-the-garage-as-a-studio.md): the garage as a studio;
  - [ADR 0127](../decisions/0127-a-drivetrain-editor-inside-the-garage.md): the drivetrain editor;
  - [ADR 0128](../decisions/0128-choosing-the-drivetrain.md): choosing the drivetrain;
  - [ADR 0138](../decisions/0138-gear-suitability-in-the-drivetrain-editor.md): gear suitability.
- Code: `plugins/ui-garage/` (with `equipment/` and `suitability.ts`), `plugins/control-virtual-gears/`, `plugins/physics-bicycle/`.
