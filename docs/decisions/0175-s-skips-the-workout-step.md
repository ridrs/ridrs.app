<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0175: S Skips the Workout Step

Status: proposed on 2026-12-12; the Next step button and the controller command added on 2026-12-12 at the maintainer's request. Builds on [ADR 0088](0088-workout-player-derives-the-target-power.md) and [ADR 0098](0098-controller-buttons-as-keys.md).

## Context

The workout player has handled the rider's "Next step" since ADR 0088: `workout.next-step-requested` is a recorded input, and the player skips the step the rider is in or ends an open step. No screen of the app published it, so a rider could not skip a step during a ride. The other ride shortcuts sit with the widget they act on: + and - in the target-power and gear widgets, R in the video world. On the trainer everything must also work with the arrows, Enter and Back or the controller alone (AGENTS.md rule 12).

## Decision

- **S skips the step.** During a ride with a workout, `ui-widget-workout` listens for S (lower or upper case) on the whole document and publishes `workout.next-step-requested`. The workout player decides, as for every other request: paused or with no workout running, the request changes nothing.
- **As + and - do:** a key with Alt, Ctrl or ⌘ and a key typed into a text field are left alone, so ⌘S stays free for the system. The widget listens only while it shows a workout that is not finished.
- **A round button "Next step"** (Lucide `skip-forward`, tooltip "Next step (S)") joins the ride's buttons through `activity/control` (order −1, before ERG): `ui-widget-workout` contributes it, drawn like Pause and ERG. It is there only while a workout runs and is not done. `ui-activity-screen` leaves a contribution that draws nothing out of the row, so without a workout Pause stands beside Finish ride as before.
- **A seventh controller command, `nextStep`, presses S**, on Z by default (A, B and Y stay as they were). Bindings kept before the command existed get it while they are read: on Z, or on the first button no other command has, so a kept `controller.json` stays valid.
- **The widget asks, it does not drive** (AGENTS.md rule 10): it still reads the step from `workout.step-changed`; the HUD panel still takes no focus.

## Consequences

- The request is the rider's input: the recording holds it, and a replay gives the same steps (`workout-skip-step-key.feature`).
- A skip is reachable with the keyboard, the arrows and Enter, or the controller alone.
- Settings › Controller lists "Next step (S)"; rebinding it swaps like any command.
