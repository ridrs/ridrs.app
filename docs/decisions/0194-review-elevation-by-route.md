<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0194: Review elevation decisions by confidence

Status: proposed on 2026-12-15

## Context

A conflict flag records disagreement between sensors. Authors need a usable elevation profile even if they never open the chart. The number of decisions requiring attention depends on evidence and ride impact.

## Decision

After the existing [grade and structure checks](0193-preview-grade-based-elevation-decisions.md), score confidence in the action on a scale from 0 to 100. At 75 or above the pipeline applies the eligible correction or retains the computed line. Below 75 it leaves the line intact and sends the case to review. The previous confirmation requirement now applies only to explicit author edits. The existing independently validated underpass treatment stays upstream.

For a correction, weight candidate fit at 60%, score advantage over the original at 20% (saturating at 20 points) and the fraction of trusted LiDAR samples at 20%. Unless independently corroborated, cap confidence at 100 minus five points per percentage point of change in consecutive slopes above ten. This guards against erasing sharp crests and valleys.

For retention, compare the highest scoring alternative with the original. Impact grows with either the largest absolute height change up to 2 m or the largest 50 m grade change up to four percentage points, whichever reaches its limit first. Scale a penalty of 50 to 100 points by this impact. Up to 30 additional points come from the relative challenge to the original (linear from a ten-point deficit to a twenty-point lead), and up to 20 from poor original fit. Identical alternatives therefore do not prompt review.

## Consequences

There is no queue quota. Corrections enter the cached profile and direct export without writing a decision file. Compatible author decisions take precedence and resetting them reveals the current computed result. Recalculation can revise automatic choices as source data changes. The comparison GPX is excluded.

On the December 2026 Amalfi fixture without test edits, cutoffs of 60, 75 and 80 left four, seven and ten cases. At 75 all ten supported corrections remained automatic, while the two further suspected errors stayed open. The 21 controls remained unchanged. This is a working threshold calibrated on an offline assessment of one route. It does not represent a measured probability.
