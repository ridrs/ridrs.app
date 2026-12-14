<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0189: Adapt Video2GPX elevation weights on steep banks

Status: proposed on 2026-12-14

## Context

On a cliff road the local terrain model can put the road alternately above and below its real position. A route can gain about the right amount of height while the rider encounters an artificial flat stretch followed by a steep ramp. The [short-bridge correction](0188-video2gpx-bridge-grades.md) needs clear approaches on both sides, which a series of crossings can lack.

## Decision

Compare the existing robust multi-source estimate with the P13 surface profile. Allow a local change of weight when rough terrain, steep banks, low terrain precision and disagreement in both heights and grades coincide. Measure grade continuity on two scales and pool evidence across nearby approaches. Bound the grade added by changes in model weight and preserve the short-bridge correction. Show the model weights in the chart.

Keep the reference elevations in the [comparison view](0187-video2gpx-reference-elevation.md). Neither the weights nor the calculated heights use the GPX elevations. See the [elevation strategy](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md) for the calculation and the Amalfi evaluation.

## Consequences

The saved profile and export use the same terrain estimator. Fine terrain data and the fallback without regional coverage retain their prior behaviour. A smoother estimate can miss a genuine grade change, so the adaptive share is limited and the original source profiles stay available for inspection.
