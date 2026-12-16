<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0206: Keep empty positions in the top centre HUD

Status: proposed on 2026-12-16, on the maintainer's request. Updates the metric layout in [ADR 0203](0203-hud-settings-panel.md).

## Context

Removing a reading moved the following readings to the left. Riders could not leave just one reading in the centre or clear the row.

## Decision

Keep three to five positions and allow any number of them to hold `null`. Metric identifiers must remain unique. Clearing a position leaves its grid cell empty in the preview and ride. Selecting a metric already shown swaps the contents of the two positions, including a blank. Add metric fills the first blank before extending the layout. Riders can separately remove an empty fourth or fifth position at the end.

## Consequences

Existing settings with three to five metrics still load. Empty positions survive a restart and reserve their space while any metric is selected. Clearing the final metric hides the grid and its padding. The editor keeps the positions available for reuse. A missing sensor reading still shows a dash. The progress ring, FTP estimate and workout cues remain independent of the chosen metrics. See the [HUD scenarios](../../tests/features/ui/hud-settings.feature) and [display check](../testing/manual-checks/settings.md).
