<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Calendar ride analysis

Use a saved ride with a course, repeated steps, a pause and at least twenty minutes of power. Keep one shorter ride available for comparison. Record the app version, language, window size, number of rides and first and subsequent comparison times.

1. Open a checked ride from a previous month. Move the pointer across all four tracks, then use Tab and the arrow keys. Record a timestamp and compare all readings. Check a missing sensor and a zero separately.
2. Select a step, check its duration and target against the workout as ridden, then clear the highlight. At 1280 × 800 and a narrower window, capture the whole page and the selected interval. Check scrolling for long workouts.
3. Return with Back. Check the same month and focused entry. Repeat in the week. Moving a completed ride to the bin must still work. Restore it and check the records again.
4. Cancel a FIT export, then save to a new path and open the file as a cycling activity. Confirm that the original ride remains.
5. Check each repeat choice in the briefing, including workout only after a route was remembered. A route no longer available should require a choice. Exit without starting.
6. Compare a remote-only ride with one also recorded here. Only the latter should have sensor data. Check both languages.
7. On a recorded route compare the endpoints with the actual ride. Select a step and follow its cyan stretch and white time marker through a pause. Expand and shrink the map. Check alignment with roads, attribution and the map on a narrow screen. Repeat offline and confirm the track remains visible. Check that a free ride without positions has no map.
8. Check both the small and expanded HUD maps during a ride after the shared loader change.

The [Cucumber scenarios](../../../tests/features/ui/ride-history.feature) use simulated sensors, providers and a save dialog.
