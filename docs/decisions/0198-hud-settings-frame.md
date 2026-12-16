<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0198: Keep the settings frame when editing the HUD

Status: proposed on 2026-12-16, on the maintainer's request. Updates the frame sizing in [ADR 0196](0196-full-window-hud-preview.md).

## Context

Opening the HUD editor resized and shifted the settings dialog. A change to the number of metrics could move it again.

## Decision

Keep the centred frame supplied by the main screen or ride menu. The HUD uses the same `data-dialog-fixed` convention as the other settings pages ([ADR 0150](0150-settings-in-one-size-with-a-side-menu-and-a-data-matrix.md)). Measure the sample panels against that frame and reserve space inside it for the controls.

## Consequences

The sample stays on the full-window backdrop. Where space is tight it can overlap the edges of the frame. The controls and close button stay clear of the sample. The editor body scrolls independently between the header and footer.
