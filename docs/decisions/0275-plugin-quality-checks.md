<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0275: Check plugin code with the workspace rules

Status: proposed on 2026-12-22.

## Context

The plugin tree had opted out of formatting, import organisation and the recommended lint rules. That let code cross a plugin boundary with different correctness checks.

## Decision

Apply the recommended rules, formatter and import sorting to all plugins. Keep simulation time restricted to the host clock. Transport, storage, external services, UI and test boundaries still need real scheduling. [Biome](../../biome.json) identifies the affected paths explicitly.

Existing accessibility findings remain visible as warnings for the named rule and file pairs. The reasons for separating those changes from formatting are specific to how riders use the controls.

| Area | Remaining work |
| --- | --- |
| Zone editor, controller mapping, settings and custom selection controls | Review semantic elements, keyboard focus and the existing arrow-key focus order together. Native replacements can add tab stops or duplicate actions. |
| Dialog backdrops, ride, training and garage pointer handlers | Distinguish event containment from actual actions before changing roles and key handlers. Verify Back and Enter against the parent view. |
| Canvas gauges, route layers, SVG charts, icons and live numbers | Check the accessible name and focus of the whole instrument before changing its drawing layers or removing duplicate labels. |
| Workout inspector, target power and licence text | Check generated field associations, spinbutton behaviour and keyboard scrolling. |
| Music player | Captions depend on the selected audio source. Empty caption tracks would give no useful content. |

The map documents its pointer exceptions on the elements themselves. A map point needs coordinates. The map shortcut is handled once at ride level.

## Consequences

New files receive the normal error levels. Review warnings in the listed files and remove each exception when its control is migrated. The [UI value baseline](../../scripts/ui-values-baseline.json) also drops as shared palette values replace local copies. Dependency Cruiser protects the ride, workout, presentation and contract import directions.
