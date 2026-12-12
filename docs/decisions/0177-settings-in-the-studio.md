<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0177: Settings in the Studio

Status: proposed on 2026-12-12

## Context

The [fixed frame and data matrix](0150-settings-in-one-size-with-a-side-menu-and-a-data-matrix.md) accommodate more services. General has grown from a few preview preferences into a mix of working controls, conditional trainer options and live explanations. The repeated button rows made it hard to match an explanation to its control. On compact displays the menu hid About.

## Decision

Use the [garage's studio](0126-the-garage-as-a-studio.md) background, section hierarchy and accent colour. Keep a familiar settings layout with visible text labels and automatic persistence. Group choices with their live descriptions and keep the preview notice beside Basics. Separate Reset from Advanced and retain the existing reset scope.

Keep the tabs explicit and local. Use the same row for short choices and provide separate layouts for controller assignments, plugin management and the matrix. Services still contribute account cards through the existing slot. Four destinations do not warrant a search index or a new plugin contract.

## Consequences

The wide view keeps the side menu while the active pane scrolls. Compact screens show two columns of destinations and a single vertical scroll area ending in About. The matrix scrolls horizontally with pinned row names. New tabs need a translated label and an icon. New settings within a tab can reuse a section and row without changing navigation.
