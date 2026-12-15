<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0193: Preview grade-based elevation decisions

Status: proposed on 2026-12-15

## Context

A LiDAR-derived terrain model can have a local vertical offset even when it follows the road's grade. Selecting a curve by absolute error alone can reward an incorrect deck. Authors also need a way to resolve a warning without interpreting every source or score.

## Decision

Compare supported changes in elevation over multiple distances. For a candidate between two fixed road stations, remove a shared vertical offset and check that the net rise and local grades are plausible. Penalise residual height errors with lower weight. Reject unreliable spans and avoid extrapolating across structures. Preserve the existing automatic safety gates. The new proposal is computed locally, previewed on both charts and recorded only after confirmation through the [existing decision mechanism](0192-video2gpx-elevation-decisions.md).

## Consequences

The default chart shows the ride, disputed spans, the comparison GPX and a confidence strip when available. The road axis and LiDAR line can be toggled directly. Authors can inspect the evidence and override suggestions. A recommendation to retain the profile is distinct from a decision to accept it. AI-assisted targets are offline hypotheses used for comparisons only. They are not independent ground truth and are never loaded by the pipeline.
