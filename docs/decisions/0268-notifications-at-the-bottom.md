<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0268: Notifications at the bottom of the main screen

Status: proposed on 2026-12-22, on the maintainer's request. Amends [ADR 0057](0057-continuing-an-interrupted-ride.md) (where the interrupted ride is offered) and [ADR 0058](0058-main-screen-layout-by-configuration.md) (the layout).

## Context

The interrupted ride was the first tile of the main screen. It pushed everything else down, showed on Ride only and could not be put off. More messages of this kind are expected, such as a trainer that could not be connected. They need one place that does not move the page.

## Decision

- **A region at the bottom of the main screen, over the page.** `ui-main-screen` offers the extension point `main/notification`. The layout names the contributions in `notifications`, the top one first. The region lies above the tiles and below the bar, the briefing and the dialogs. On the phone it ends above the bottom bar.
- **The page keeps its end reachable.** It gets as much room at its bottom as the notifications are tall.
- **Out of reach beneath a dialog, the briefing and the open mobile menu** (`inert`), like the page.
- **One look:** `Notice` in `@ridrs/ui-preview` draws the text, the actions and a cross. The text is a `role="status"`. There is no timer, because a notification asks for a decision.
- **The plugin keeps its texts, permissions and logic.** It contributes a component, as for a tile.
- **The interrupted ride is the first one.** Continue ride has the focus after the start unless the rider has already moved it. The cross is named Later. It hides the ride until the next start of the app and leaves the recording open. The client remembers that by session for as long as the page lives.

## Alternatives

An app state `app.notification` that any plugin writes, like `job.entry` ([ADR 0114](0114-background-jobs.md)), would allow a history. Texts would have to travel without a language, and the plugin that shows them would need the right to call every service an action may use. No history is asked for.

## Consequences

- If a newer ride is interrupted after Later, the next start offers only the newer one and seals the older one as `recovered`, as before.
- The activity screen shows no notifications. A message during a ride would need a region there.

## Open

The notification for a trainer that could not be connected, with the offer to connect another one.
