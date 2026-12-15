<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0192: Resolve disputed elevations on the shared route grid

Status: proposed on 2026-12-15

## Context

The [independent evidence](0191-video2gpx-elevation-evidence.md) can disagree even after checking a road axis. A warning can also describe an underpass already corrected. An author needs to compare and reverse local choices without changing the horizontal track, timing or the reference GPX.

## Decision

Rank continuous local candidates in the Python pipeline. Retain the source warnings separately from the review status. Keep automatic changes conservative. A score measures agreement with the available evidence and is not a probability. The editor previews on a copy of the same grid and submits one decision at a time through the sidecar. Persist decisions separately from disposable output and match the geometry of each interval on recalculation. Use the same solver in direct export and profile generation.

## Consequences

Old profiles remain readable. The new editor needs a current profile. A saved choice can outlive a change in evidence, but an incompatible interval must be reviewed again. A new measurement campaign is still needed to calibrate thresholds. See the [editor checks](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md#resolving-disagreements).
