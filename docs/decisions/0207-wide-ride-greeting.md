<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0207: The wide Ride greeting and Next Ride panel

Status: proposed on 2026-12-18. Amends [ADR 0074](0074-the-kinetic-look.md) and [ADR 0129](0129-the-next-ride-open-to-the-right.md).

## Context

The dark diagonal bands covered much of the landscape on wide screens. Moving them left made them visible through the source label and made the panel appear cut off. The maintainer’s reference shows a bold white greeting over a lighter sky and a separate dark panel.

## Decision

At 1200 px and above, fill the greeting in the existing display face and place the lime line below the question. Move both diagonal bands left and reduce their opacity gradually towards the open sky. Extend the Next Ride background over both bands before fading it out. Keep the text and controls within the original five columns. Light the top left corner of the panel and continue the lower rim into the photograph by darkening and blurring the picture below it. Use the measured row edge so the effect follows the panel as its content changes.

## Consequences

The background and drop target reach farther right. The greeting takes a little more height. The medium layout keeps its outlined greeting and the compact layout still hides it. Other page titles keep their existing treatment.

See the [display check](../testing/manual-checks/daily-landscape.md) and the [Next Ride scenarios](../../tests/features/ui/next-ride.feature).
