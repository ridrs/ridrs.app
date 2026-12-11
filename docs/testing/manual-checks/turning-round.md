<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Turning Round onto a Video of the Same Road

The decision: [ADR 0170](../../decisions/0170-turning-round-onto-a-video-of-the-same-road.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)) with a real smart trainer or the developer companion's simulated trainer, and the Van Gestel videos Lahntal–Marburg and Marburg–Lahntal downloaded: one valley road, filmed both ways.

- In the briefing with Lahntal–Marburg chosen, wait until the video of Marburg–Lahntal is readied.
- Ride Lahntal–Marburg, or teleport to about 8 km. A button shows at the bottom: "R  Umdrehen · Marburg–Lahntal" (in German).
- Press R: the picture cuts to Marburg–Lahntal at the same place, looking the other way; the profile, the map and the remaining distance are Marburg–Lahntal's, from about 14 km on.
- Again, but reach the button with the arrows and press Enter: the same.
- In the first 1–2 km of Lahntal–Marburg the button does not show: turning round there would leave less than 1 km of Marburg–Lahntal.
- On a route no video runs the other way (Grimone 1 before Menglon), no button shows.

Record the route, the distance, how long the picture took to show the other video, and whether the place in both videos is the same. Without hardware, `tests/features/world/route-junctions.feature` and `tests/features/world/turning-round.feature` run the same parts.
