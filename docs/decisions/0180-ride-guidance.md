<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0180: Guidance below the ride facts

Status: proposed on 2026-12-13

## Context

The top centre sits in the rider's line of sight. The left player already gives the interval duration, countdown, power, repetitions and overall progress. The route box shows the full course. A second copy makes a rider scan the same information twice. A moving, unlabelled slice of road also makes it hard to judge when the effort will end.

## Decision

Keep time, distance and speed in place. Give the space below them to the next decision the rider can make. During a workout, show one cue based on the prescription and live measurements. Give imminent changes priority. Leave power corrections to ERG when it is on. Outside a workout, show the road ahead and its next confirmed crest or climb. On a categorised climb the whole ascent stays in view, with the summit at the right edge.

Use the existing UI contracts, workout timeline, route offer and track offset. Derive guidance in the gauge HUD without publishing events or looking for another plugin's DOM. Keep the prescription available before the first ride data arrives. The [rider guide](../features/ride-guidance.md) records the display thresholds.

## Consequences

The centre can go quiet on steady ERG steps or flat roads. The rider can still read the plan on the left. A step without a known duration cannot receive a timed preview. A rise without a confirmed descent cannot receive a local crest marker. The summit countdown is an estimate based on current speed. Check the [display at riding distance](../testing/manual-checks/ride-guidance.md) before release.
