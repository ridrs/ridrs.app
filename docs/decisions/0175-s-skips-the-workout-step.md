<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0175: S Skips the Workout Step

Status: proposed on 2026-12-12. Builds on [ADR 0088](0088-workout-player-derives-the-target-power.md).

## Context

The workout player has handled the rider's "Next step" since ADR 0088: `workout.next-step-requested` is a recorded input, and the player skips the step the rider is in or ends an open step. No screen of the app published it, so a rider could not skip a step during a ride. The other ride shortcuts sit with the widget they act on: + and - in the target-power and gear widgets, R in the video world.

## Decision

- **S skips the step.** During a ride with a workout, `ui-widget-workout` listens for S (lower or upper case) on the whole document and publishes `workout.next-step-requested`. The workout player decides, as for every other request: paused or with no workout running, the request changes nothing.
- **As + and - do:** a key with Alt, Ctrl or ⌘ and a key typed into a text field are left alone, so ⌘S stays free for the system. The widget listens only while it shows a workout that is not finished.
- **The widget asks, it does not drive** (AGENTS.md rule 10): it still reads the step from `workout.step-changed`, and it still takes no focus.

## Consequences

- The request is the rider's input: the recording holds it, and a replay gives the same steps (`workout-skip-step-key.feature`).
- S has no on-screen button and no controller binding yet. On the trainer, a rider with only a controller cannot skip a step (AGENTS.md rule 12); a button or a binding is a later change.
