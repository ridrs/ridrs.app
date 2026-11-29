<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0125: Removing the Free Ride and Ride Again Tiles; Two Diagonal Bands behind the Ride Page

Status: accepted on 2026-11-29 by the maintainer ("no extra button. free ride starts from the video tile"; the bicycle line, the profile note and the saved-ride notice of the free-ride tile are dropped, not moved) and implemented the same day. Amends [ADR 0058](0058-main-screen-layout-by-configuration.md), [ADR 0059](0059-app-areas-as-a-clickable-preview.md), [ADR 0064](0064-ride-debriefing-and-activity-upload.md), [ADR 0075](0075-data-sources-for-the-athlete-profile-and-the-training-plan.md), [ADR 0122](0122-a-picture-behind-the-greeting.md) and [ADR 0123](0123-the-next-ride-as-a-tile-filled-by-the-plan.md); continues [ADR 0118](0118-removing-events-hidden-cards-and-plan-placeholders.md) and [ADR 0121](0121-removing-map-pacers-groups-weekly-goal-achievements-and-account.md).

## Context

Since [ADR 0123](0123-the-next-ride-as-a-tile-filled-by-the-plan.md) the Ride page starts with the next ride. Beside it the tile of `ui-tile-ride-start` ("Free ride", "Ready to ride?", Start ride) offered a second start, and below it the card `ui-area-ride/ride-again` offered a third one, for the route ridden last. Three starts on one page compete with each other, and the routes below already start every route. The next ride's background was one gradient from navy to the picture; the maintainer's reference shows two diagonal lines across it instead.

## Decision

- **No free-ride tile.** The plugin `ui-tile-ride-start` is gone, with its place in `layout.json`. A free ride starts from a route: its "Go" opens the briefing with the route fixed, and "No workout" there is a free ride on that route. A workout's "Ride" and the next workout still open the briefing with the route to choose, "Free ride" among the choices. The main screen gets no other start button.
- **What the tile showed goes with it.** "Riding My bike · 10.0 kg" (the garage and the briefing still show the bicycle), the note that the athlete profile is not available and the next ride uses default values (the settings row still says "Not available"), and "Ride saved" or "Ride could not be saved" with the names of the recording and its FIT file (the debriefing still saves and says so).
- **No Ride again.** The contribution `ride-again` of `ui-area-ride` is gone, and with it the area document's `lastRoute`. The document is not strict: a `lastRoute` kept before is dropped on reading.
- **Two panes of glass behind the Ride page.** Over the picture behind the greeting and the first tiles (`ui-main-top-bar/hero`) lie two translucent dark panes, one on the other, from its top to its foot, behind the greeting and the tiles alike. Both start at the left edge and end in a diagonal line (110°); the upper one ends sooner. Where both lie the picture is darkest, between the two lines only the lower one dims it, right of them it is clear. On a compact screen the lines lie further right. This replaces the single gradient from the left.
- **The next ride is one pane of glass.** The tile is a translucent navy pane, thicker on the left and thinner to the right, so the bands and the picture show through it and the lines run on under it. Its title is in volt. The workout and the route stand on the pane itself, apart by a hairline (side by side) or a rule (stacked), not as cards of their own. No layer lies over the tile's edge (an inset shadow of 1 px), so it stays whole all the way round. Without `backdrop-filter` the tile keeps its plain card.
- **The layout** is now the interrupted ride, the next ride (wide 7, medium 12: narrower than before, so more of the picture shows) and the routes.

## Consequences

- The ride path stays usable with the arrows, Enter and Back alone (AGENTS.md, rule 12): the routes and their "Go", the briefing and the next ride's Start are all buttons in the focus order.
- Tests: scenarios that only needed a ride running start it with the step "I start a free ride", which asks for the start through the UI bridge as the tile did without a briefing. The briefing scenarios come in through a route's "Go" or a workout's "Ride". The native-app scenarios find the saved recording and FIT file in the data directory instead of in the saved-ride notice. The scenarios of the bicycle line, the profile note, Ride again and "Start ride" itself are removed with them; `app-areas.feature` checks that the layout places neither tile and that the plugin is gone, and `next-ride.feature` checks the two bands of the picture, that the workout and the route are no cards and that no layer covers the tile's edge.
- Each of these comes back only with a use case of its own (AGENTS.md, rule 3).
