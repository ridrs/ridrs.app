<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0183: Configurable ride HUD

Status: proposed on 2026-12-13

## Context

A rider following short repeats may want a narrow cadence scale, a persistent FTP reference and a counter for each set. The same rider on a route may prefer distance and gradient. Three separate UI contributions display these choices. Settings can open during the ride.

## Decision

Keep one validated user document in `ui-settings`. Publish it as `hud.settings` and merge changes through `hud.set-settings`. Only display code reads it. Leave recorded events, athlete zones, the workout timeline and trainer targets unchanged.

Offer a `settings/hud-preview` slot so the gauge plugin can draw its own instruments with example readings. Use the same scale functions and marker rules for both views. Keep activity-specific readings out of settings inputs.

Preserve the previous layout by default. Count repeat depth from the innermost block, so depth one preserves the existing workout list. A grouped block shows the current round while riding, the first before it starts and the last after it ends.

## Consequences

The rider can change the layout during a ride or replay. Without a settings provider the display uses the same defaults. Changing a scale can move a marker outside the visible range. The centre value continues to show the measured number. [HUD settings](../features/hud-settings.md) lists the available choices.
