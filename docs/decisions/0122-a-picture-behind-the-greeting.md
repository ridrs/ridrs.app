<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0122: A Picture Behind the Greeting, and No Devices Tile

Status: accepted on 2026-11-28 by the maintainer ("please add a hero image to the home page … take the preview image from the planned route for the next ride. if none is picked, take this [photo] … keep our current theme and style", then "delete the devices card" and "please use the modified hero"). Amends [ADR 0058](0058-main-screen-layout-by-configuration.md) and [ADR 0059](0059-app-areas-as-a-clickable-preview.md).

## Context

Ride, the main screen (ADR 0120), opened with the greeting on the plain page, while the areas (Training) and a route's details open under a big picture. The rider prepares the next ride with a route whose offer may carry a picture (`thumbnail`, `tile`). Beside the start tile stood the devices tile, which repeated the device status among the global actions at the top.

## Decision

- **A backdrop in the layout.** `ui-main-screen` gains the extension point `main/backdrop` and the layout field `backdrop`. While the tiles are shown (not on a screen of the content area), it places that contribution behind the top bar and the first row of tiles (`.ms-backdrop`, `clamp(460px, 70vh, 720px)` tall, `clamp(300px, 52vh, 420px)` when compact), in the scrolling column, so it scrolls with them. The top bar and the tiles stand above it.
- **The top bar's plugin fills it.** `ui-main-top-bar/hero` reads `ride.next` and `route.offer`: the picture of the next ride's route (`thumbnail`, else `tile`) with its credits, else ridrs' own picture of a winding mountain road at dusk (`client/assets/pictures/`, made by the maintainer, no credits). It darkens from the left, where the greeting and the start tile stand, and fades into the page at its foot; a route's credits stand at its top right, where no tile covers them.
- **The start tile is glass, and the first row is its own.** `ui-tile-ride-start` spans the whole row and keeps its card to the left (at most 760 px), translucent with a blur where the WebView can, so the picture shows through it and beside it.
- **No devices tile.** `ui-devices` no longer contributes `devices` to `main/tile`; the device status among the global actions opens the device setup, as before. The setup always opens with its rows (a tile row no longer asks for a kind's details).

## Consequences

- The main screen still names no plugin; `layout.json` names `ui-main-top-bar/hero`. Without it, or with the plugin stopped, the page is as before.
- Tests: `home-hero.feature` (fixture routes in `tests/fixtures/plugins/home-hero/`). `devices-tile.feature` becomes `device-setup.feature`, opened from the device status; "I open the device setup from the main screen" presses the device status. `main-screen-layout.feature` shows the Ride area's tiles beside the start tile; `keyboard-navigation.feature`, `device-setup-proof.feature` and `main-menu.feature` no longer name the tile.
