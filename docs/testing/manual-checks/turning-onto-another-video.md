<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Turning onto Another Video at a Junction

See [ADR 0169](../../decisions/0169-turning-onto-another-video-at-a-junction.md) and [ADR 0205](../../decisions/0205-video-junction-directions.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)) with a real smart trainer or the developer companion's simulated trainer, and the Van Gestel videos Col de Grimone 1 and Col de Menée 1 downloaded. They meet at Menglon, at about 10.9 km of each.

- After the start the log says nothing about `route-junctions`; `videos/route-junctions.json` lies in the media place.
- In the briefing with Grimone 1 chosen, wait until the video of Menée 1 is readied (its fragment index, if it is a YouTube download).
- Ride Grimone 1, or teleport to about 10.3 km. About 300 m before Menglon the round arrow buttons appear at the lower left, with Grimone 1 focused. Check the names and directions against the road.
- Focus Menée 1 with the arrows. 50 m before the junction the card shows the chosen way alone.
- At the junction the picture cuts to Menée 1 at the same crossing; the profile, the map and the remaining distance are Menée 1's from 10.9 km on; the trainer follows the new gradient within a few seconds.
- Again with nothing pressed: the ride stays on Grimone 1 and the card goes.
- Again with Back while the card shows: the card goes, the focus returns where it was, the ride stays on Grimone 1.

With Grimone 3 and Menée 3 downloaded, teleport to km 24.74 on Grimone 3. Check at 960 px width and in fullscreen.

- Initially only arrows show. Grimone 3 points left and starts selected. Menée 3 points straight. Click the selected arrow to reveal the current route name. Check that the buttons stay in place.
- Ride past km 25.010 without choosing. Jump back to km 24.74. The choices appear again.
- Press Right to select Menée 3. One tooltip shows its name and 6.6 km remaining, clear of the HUD. At km 24.960 only the selected arrow remains at the junction. At km 25.010 the ride joins Menée 3 at km 30.925. Check the picture, map and gradient.
- On a route with a lead-in, check that Skip intro has the corner to itself until the intro ends or the rider rolls.

Record the route, the distance of the junction, how long the picture took to show the other video, and whether the place in both videos is the same. Without hardware, `tests/features/world/route-junctions.feature`, `tests/features/world/turning-onto-another-video.feature` and `tests/features/activity/activity-session.feature` run the same parts.
