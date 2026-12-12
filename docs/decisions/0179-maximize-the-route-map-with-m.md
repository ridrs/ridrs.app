<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0179: Maximize the Route Map with M

Status: proposed on 2026-12-12, on the maintainer's request. Builds on [ADR 0097](0097-route-map-maplibre-and-openfreemap.md) (the route map with MapLibre GL and OpenFreeMap tiles), [ADR 0164](0164-teleport-the-ride-from-the-route-profile.md) (teleporting the ride) and [ADR 0169](0169-turning-onto-another-video-at-a-junction.md) (joining another video at an entry distance).

## Context

During a ride the route box at the top right (`ui-hud-gauges/route`) shows a small tilted map following the rider and the elevation profile below it. To see the whole route at once, see which other downloaded videos lie nearby or along a GPX route, and jump straight to any place on the route or onto another video, the maintainer asked to maximize the mini-map in the activity window with the `M` hotkey, draw the route and the other videos on the big map, and teleport to a clicked position.

## Decision

1. **Toggling the big map.** Pressing `M` (either case, with no modifier, outside text fields, and not while the ride beneath a dialog is `inert`) or clicking the mini-map in `route-box` opens the maximized route map (`route-big-map`) over the HUD (`activity/hud`, leaving the title bar above and the ride's round buttons at the bottom right clear). Pressing `M` again, pressing Back (`ctx.onBack`, Escape, Backspace or the controller's back button) or clicking the close button returns to the mini-map; ending the ride closes it as well. On a free ride the mini-map stays hidden, while `M` still opens the big map when downloaded videos exist on the device.
2. **North-up overview with other downloaded videos.** With WebGL and OpenFreeMap tiles ([ADR 0097](0097-route-map-maplibre-and-openfreemap.md)), MapLibre GL draws an interactive north-up map (`pitch: 0`, pan and zoom enabled, rotation off) fitted initially to the active route's bounds (or to all downloaded videos on a free ride), updating the part ridden and the rider marker live without overriding the rider's pan and zoom. Without WebGL or offline, a north-up SVG map draws the tracks on a dark grid. Once the big map opens, `ui-hud-gauges` lazily reads and caches the GPX tracks of all other `ready` standalone video offers (`listedOffers` with `kind === 'video'`, leaving out route-only videos of [ADR 0176](0176-videos-published-only-for-routes.md)) from `route.offer`, measured with their plausible track distances (`@ridrs/ride`), and draws them in sky-cyan with a wider glow underneath the active route so both off-route branches and video-covered stretches along a GPX route show clearly.
3. **Click to teleport or switch onto another video.** A click within `40 px` of a shown track projects onto the closest segment in viewport pixels (`pickMapTarget`):
   - **Active route:** where the click hits the active route (including roads shared with another video within `12 px`), `ui-hud-gauges` publishes `activity.teleport-requested` with the track distance less the track-to-odometer offset ([ADR 0164](0164-teleport-the-ride-from-the-route-profile.md)); if a video route joined mid-ride (`entry > 0`) is clicked before odometer `0`, it re-anchors the route with `activity.world-requested` ([ADR 0171](0171-turning-round-within-the-same-video.md)).
   - **Another video:** where the click hits another video's track away from the active route, `ui-hud-gauges` publishes `activity.world-requested` ([ADR 0108](0108-activity-menu-over-the-ride.md), [ADR 0169](0169-turning-onto-another-video-at-a-junction.md)) with `{ world: { ...video.world, entry } }` at the clicked plausible distance along that video.
   - The big map stays open after a teleport so the rider can inspect or click again.
4. **Terrain windows on backward jumps and mid-ride entries.** `WorldPublisher` (`@ridrs/ride`) republishes a terrain window immediately whenever the presented distance moves behind the current window's origin (a backward teleport) and anchors its initial window on mount at the current non-negative odometer when `entry > odometer` (`startDistance < 0`).

## Consequences

- Both teleports on the active route and jumps onto another video enter the bus as recorded rider inputs (`activity.teleport-requested`, `activity.world-requested`), so recordings and replays follow the exact same path.
- Other videos' GPX tracks are fetched and parsed only when the rider opens the big map for the first time, and cached in memory across openings.
- Scenarios: `tests/features/ui/maximize-route-map.feature` (`@ui`) and Vitest unit tests in `plugins/ui-hud-gauges/client/route.test.ts`, `map-key.test.ts`, and `packages/ride/src/world-publisher.test.ts`; the interactive MapLibre tiles and video seek feel are checked by hand ([manual check](../testing/manual-checks/teleport.md)).
