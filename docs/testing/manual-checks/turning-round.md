<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Turning Round onto a Video of the Same Road

The decisions: [ADR 0170](../../decisions/0170-turning-round-onto-a-video-of-the-same-road.md) and [ADR 0171](../../decisions/0171-turning-round-within-the-same-video.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)) with a real smart trainer or the developer companion's simulated trainer, and the Van Gestel videos Lahntal–Marburg and Marburg–Lahntal downloaded: one valley road, filmed both ways.

- In the briefing with Lahntal–Marburg chosen, wait until the video of Marburg–Lahntal is readied.
- Ride Lahntal–Marburg, or teleport to about 8 km. Only the U-turn arrow shows at the lower left. Focus it with the arrows. The tooltip shows "Umdrehen · Marburg–Lahntal" in German and the R shortcut. Move focus away to hide it.
- Press R: the picture cuts to Marburg–Lahntal at the same place, looking the other way; the profile, the map and the remaining distance are Marburg–Lahntal's, from about 14 km on.
- Again, but reach the button with the arrows and press Enter: the same.
- In the first 1–2 km of Lahntal–Marburg the button does not show: turning round there would leave less than 1 km of Marburg–Lahntal.
- Within one video ([ADR 0171](../../decisions/0171-turning-round-within-the-same-video.md)): ride Col de Menée 3 to about 5 km; the button names Col de Menée 3 itself. R jumps within the video to about 11.9 km, on the way back down at the same place; the profile and the remaining distance follow.
- On a route no video runs the other way (Grimone 1 before Menglon), no button shows.

Record the route, the distance, how long the picture took to show the other video, and whether the place in both videos is the same. Without hardware, `tests/features/world/route-junctions.feature` and `tests/features/world/turning-round.feature` run the same parts.
