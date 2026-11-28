<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0120: One Menu Across the Top, and Ride as the Main Screen

Status: accepted on 2026-11-28 by the maintainer ("composition change: no left menu, merge home and ride into one tab. only top menu", with the choices: the tab is called Ride and shows the tiles, then the routes; the next ride, the jobs and the trash go into the bar at the top; the menu stays at the top on a narrow window too). Amends [ADR 0058](0058-main-screen-layout-by-configuration.md), [ADR 0059](0059-app-areas-as-a-clickable-preview.md) and [ADR 0096](0096-next-ride-and-recycle-bin-in-the-menu.md).

## Context

The main screen had a menu down its left side (a bottom bar on a narrow window) with the entries Today, Ride and Training, and at its bottom the next ride, the jobs and the trash. The global actions floated over the top right of the page. Today (the tiles) and Ride (the routes) were two pages, although both answer the same question, what to ride now, and the rider moved between them for almost every ride.

## Decision

- **One bar across the top.** `ui-main-screen` places the menu (`main/menu`) and the global actions (`main/action`) together in one row above the page (`.ms-header`, grid areas `"header" "main"` at every breakpoint); the page scrolls under it. There is no menu at the side and no bottom bar. On the Mac the bar starts after the window's own buttons (`--ridrs-title-bar`), and pressing its empty parts moves the window as the strip at the top did. A compact window wraps the bar into two rows: the menu, then the actions.
- **The menu runs across.** `ui-main-menu` shows the brand, the entries of `menu/item` as tabs, and at its end, next to the actions (`.mm-end`), the next ride (`menu/section`) and the footer (`menu/footer`). The footer's entries keep the item contract and are drawn as round buttons like the global actions, their labels kept as their names. The menu has no entry of its own any more.
- **Ride is the main screen.** The menu entry Ride is the Ride area's (`ui-area-ride`): it leads to `main` and is the current page there and on the route details. `main` shows the greeting and the tiles, then the routes, a full-width tile `ui-area-ride/routes` (filters, Worlds and routes, Scenic). A route opens its details on the screen `ride`; Back leaves the quality dialog first, then the details, back to `main`. Without an open route (after a reload) `ride` shows the routes. Search and the refinement's action lead to `main`.
- **The next ride is a pill.** At the end of the menu `ui-next-ride` is one pill: its title and the play arrow, then the two places to drop a workout and a route onto, as before one control that opens the briefing. Medium, its places are icons; compact, it is not shown, as before.
- **Jobs and trash are round buttons.** Their counts sit at the top right; the trash shows its count only while it holds something, and its drop hint appears under it.

## Consequences

- `MenuEntry` of `@ridrs/ui-preview` takes `pages`, the area's other screens on which its entry is the current page.
- Without `ui-area-ride` the menu has no entries; the main screen and its tiles work as before.
- The scroll fade under the floating actions (`--ms-scrolled`, `--ms-hero-end`, `--ms-scrollbar`) and the spacer that kept their row free are gone: the actions no longer stand over the page. A picture across the top of an area now starts under the bar.
- Tests: `main-menu.feature` describes the bar across the top and the merged Ride page; `app-areas.feature`, `language.feature`, `controller-bindings.feature`, `garage.feature`, `main-screen-layout.feature`, `next-ride.feature`, `recycle-bin.feature` and `app-area-changes.feature` name Ride and Training instead of Today, Ride and Training, and the end of the menu instead of its bottom.
