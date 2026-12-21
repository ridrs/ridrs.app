<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0239: Choose inclusive ranges in the global training search

Status: proposed on 2026-12-18

## Context

The time ceiling in [ADR 0204](0204-search-by-training-time.md) lets a rider find a route under an hour. Riders also want a minimum duration, a distance window or a specific training load. Adding a button for each combination would push most filters out of view.

## Decision

Keep optional lower and upper bounds in the global dialog. Compare seconds and metres directly against the limits expressed in minutes and kilometres. Use the same rounded TSS as the workout result. Each active bound includes its endpoint and requires a known value. A fully open range removes the criterion. Keep the duration range across catalogue changes.

Use two named range inputs on one rail. The rightmost position means no ceiling. Give the first two hours four divisions of 30 minutes and the next four hours two divisions of 120 minutes. Other scales have equal intervals. Show categorical choices on demand.

## Consequences

The UI alone maps pointer positions to display units. Filtering remains testable without a browser. A keyboard or controller can adjust either bound and move on without a pointer. The briefing and ride menu keep their existing draft selection and workout length controls.
