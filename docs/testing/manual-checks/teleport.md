<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Teleport from the Route Profile

The decision: [ADR 0164](../../decisions/0164-teleport-the-ride-from-the-route-profile.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)) with a real smart trainer or the developer companion's simulated trainer. Ride a video route and a GPX route with videos, such as the Ötztaler Radmarathon:

- The elevation profile at the top right shows a pointer cursor; the rest of the route box lets clicks through.
- A click far ahead in the profile moves the rider marker in the profile and on the map there within a moment, and the remaining distance follows.
- The video, or the road, shows the new place: the video seeks there without a long black frame, the road loads the terrain there.
- The ride goes on with the speed it had; the trainer's resistance follows the new gradient within a few seconds.
- A click behind the rider moves the ride back.
- After a cut of a video route, a click near the route's end lands near the end of the video.

Record the route, where you clicked, the distance shown before and after, and how long the video or road took to show the new place. Without hardware, `tests/features/physics/teleport.feature`, `tests/features/ui/route-box.feature` and `tests/features/recording/replay-a-teleport.feature` run the same parts.
