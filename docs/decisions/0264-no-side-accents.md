<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0264: Avoid curved left accents on rounded boxes

Status: proposed on 2026-12-22

## Context

A thick left border or a horizontal inset shadow follows the rounded corners of a box. The resulting bracket looks like a fragment of a focus ring. The same shape appeared on selected rows, warnings and workout cues.

## Decision

Do not draw a highlight that curves around the left corners of a box. Use a tinted surface, a uniform contour or the [shared focus ring](0107-spatial-navigation-modality-and-fullscreen-cursor.md) as appropriate. Straight lines are allowed, including the repeat bars and zone markers beside workout steps.

## Consequences

The [UI check](../../scripts/check-ui-values.ts) rejects the combination of rounded left corners and a left accent, including in state rules, before it can update the literal baseline. Static checks do not resolve every runtime style or the full CSS cascade. Review dynamically composed styles with keyboard focus on a neighbouring control.
