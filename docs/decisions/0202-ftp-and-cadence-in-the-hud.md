<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0202: FTP and cadence in the HUD

Status: proposed on 2026-12-16

## Context

The ramp test estimate sat in the lower corner, away from the workout cues. A steady cadence occupied the coaching line even when the rider needed a power cue.

## Decision

Give the FTP widget a `hud/ftp-test` slot below the ride facts. Select the live or sample contribution by key. Keep the full-screen result and the estimate calculation in the widget. Leave room for time-sensitive workout cues below the estimate.

Show cadence targets on the dial and in the centre only when a reading calls for a correction. Apply the existing tolerance to both. Keep the measured cadence and the underlying workout targets unchanged.

## Consequences

The [FTP test](../features/ftp-test.md) shares the progress ring with the current cue. The plain HUD hosts the same widget at the top centre. The [guidance](../features/ride-guidance.md) can fall back to power or stay quiet. Upcoming cadence changes first appear when the new step needs a correction.
