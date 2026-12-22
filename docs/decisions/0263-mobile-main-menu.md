<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0263: Put areas below the mobile page and global actions in a menu

Status: accepted on 2026-12-22 for the mobile main app

## Context

The [desktop bar](0120-one-menu-across-the-top-and-ride-as-the-main-screen.md) wraps on a phone. Android system bars can cover the first and last controls. A narrow desktop window still needs the desktop controls.

## Decision

The native host marks its root on Android and iOS. The mobile frame places the brand and menu button above the scrolling page and gives the area entries a row below it. The mobile action order comes from the main layout. The menu includes the footer contributions and keeps them mounted while closed so the status indicator can follow the existing action and an armed drop target can appear. A modal dialog or open menu makes the underlying page inert. Mobile Back skips handlers of inert pages, including pages that finished loading after the menu opened.

## Consequences

The mobile menu adds a tap to reach global actions. Ride and Training remain directly accessible. The desktop layout, including its compact breakpoint, and the companion keep their own navigation. See the [display check](../testing/manual-checks/mobile-main-menu.md).
