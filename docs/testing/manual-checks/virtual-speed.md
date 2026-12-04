<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Virtual Speed

What the feature does: [README](../../../README.md#virtual-speed-the-physics-engine).

Check (run the app with `tauri dev` or `tauri android dev`, see [the native app](../../../README.md#the-native-app-start-a-ride-and-see-power-and-cadence)) with a real smart trainer, or with the developer companion's simulated trainer (profile `steady`, 220 W) if none is at hand:

- Ride at a steady 200 W: the speed rises and settles near 34 km/h within about a minute.
- Stop pedalling: about 2 s later the speed starts to decay (stale power) and slowly reaches 0.0 km/h. The distance stops growing.
- Without a trainer: 0.0 km/h and 0.00 km, power shows `–` with "no source".
- Finish and start a new ride: speed and distance start again at zero.

Record the platform, the power source, the time to reach 30 km/h at 200 W, and whether the speed display looks smooth enough at 4 updates per second (Phase 7 makes it fluid). Without hardware the same composition runs in `tests/features/apps/ride-with-virtual-speed.feature` with the `simulated-trainer` fixture.
