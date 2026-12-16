<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0196: Preview the HUD around the settings dialog

Status: proposed on 2026-12-15. The frame sizing is superseded by [ADR 0198](0198-hud-settings-frame.md). Updates the preview layout in [ADR 0186](0186-edit-the-hud-in-place.md) and the fixed frame in [ADR 0150](0150-settings-in-one-size-with-a-side-menu-and-a-data-matrix.md).

## Context

The miniature ride inside Settings used a fixed aspect ratio. Its size, spacing and line breaks differed from a ride in the same window. Transparent edit targets also stopped matching the panels as they changed size.

## Decision

Mount the existing `settings/hud-preview` slot on the modal backdrop beside the frame. The main and activity dialogs share this arrangement. The preview uses the ride's insets and intrinsic panel sizes. Only narrow or very short windows reduce the sample to leave room for the editor.

The contributors mark editable panels with `data-hud-part`. Settings measures those panels and places the editor in the free space. Selecting a panel opens the same controls as the corresponding button in the editor. Sample data stays outside keyboard navigation. The sample gear has no shift handler or focus target.

## Consequences

The [HUD editor](../features/hud-settings.md) temporarily replaces the fixed settings frame. Returning to Settings restores the previous tab and focuses the HUD entry. Leaving the dialog removes the sample and its observers. Editing during a ride leaves the live instruments mounted beneath the backdrop.
