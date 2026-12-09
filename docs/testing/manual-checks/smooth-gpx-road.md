<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: A Smooth Road Along a GPX Route

The decision: [ADR 0160](../../decisions/0160-the-road-view-draws-a-smoothed-line.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)), on mains power (WebKit runs at 30 Hz in Low Power Mode, see [debugging](../../agents/debugging.md)) and on the built-in 120 Hz display. Ride a GPX route of `route-source-local` or Scenic, such as the Ötztaler Radmarathon, where the road shows (between its videos), with a real smart trainer or the developer companion's simulated trainer:

- In curves the road's edges and lines bend evenly, without corners.
- On a steady climb or descent the view neither bobs nor nods.
- Into and out of a curve the view turns evenly, without jerks.
- Every 300 m (the road built anew) nothing moves or flickers, near or far, and no frame stalls.
- The plain and the ground beside the road do not jump.

Record the route, the stretches ridden and anything that jerks, with the distance where it happens. Without a display, the geometry runs in `tests/features/world/smooth-road.feature`.
