<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0186: Edit the HUD in place

Status: proposed on 2026-12-14

## Context

The [configurable HUD](0183-configurable-ride-hud.md) showed only the three dials in Settings. A rider had to start a ride to judge the size and position of the other panels. Settings can also open during a ride, when a second set of controls could interfere with the trainer.

## Decision

Use the existing preview slot as an inert 1440 × 810 ride surface. Each contributor shares its presentation components with the ride and supplies sample data. The route uses the track renderer. The preview has no map commands or trainer and workout key bindings. Settings scales the surface as one unit and keeps its edit controls at normal size. The editor occupies the space between the panels or follows the preview on small screens.

Keep the HUD document at version one. The loader supplies defaults for the optional LTHR reference and route distance display. The existing average preference now controls just the markers. Validate three to five distinct metrics, preserving the original three by default. Keep partial service requests free of defaults so an edit to one panel cannot reset another.

## Consequences

The [HUD settings](../features/hud-settings.md) work without an active ride or network connection. A single sample can show elements from several ride modes. The preview represents a landscape layout. Actual panel widths and line breaks depend on the ride window.
