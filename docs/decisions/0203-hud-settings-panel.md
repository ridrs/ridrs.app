<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0203: Edit the HUD in the settings tab panel

Status: proposed on 2026-12-16, on the maintainer's request. Updates [ADR 0198](0198-hud-settings-frame.md) and [ADR 0183](0183-configurable-ride-hud.md).

## Context

The HUD editor kept the frame size but replaced the settings menu. Riders also had to remove metrics from the end of the list and use the same average marker choice for power and heart rate.

## Decision

Use the regular settings tab panel, cards and toggles. Keep the sample on the main or ride backdrop. Measure the sample against the frame to place the header and keep the full menu and panel clear of the instruments. On small screens the sample can shrink.

Give each of four or five metrics its own remove button. Preserve the order of the others and the existing minimum of three. Give power and heart rate separate marker flags. Read older version 1 documents by copying the shared flag into both choices. Write the new shape on the next change.

## Consequences

Any other tab exits the preview. Done closes the selected display and focuses the HUD tab. Markers change independently in the sample and the live ride. Both average numbers stay visible. The [HUD scenarios](../../tests/features/ui/hud-settings.feature) cover persistence and the [display check](../testing/manual-checks/settings.md) covers placement.
