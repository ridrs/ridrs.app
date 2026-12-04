<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Heart Rate and Values at Different Rates

How the feature came about: [Phase 4 heart rate and values at different rates](../../history.md#phase-4-heart-rate-and-values-at-different-rates).

Check with a real heart-rate sensor, on a phone or the Mac (run the app with `tauri dev` or `tauri android dev`, see [getting started](../../guide/getting-started.md#the-native-app)), with or without a trainer:

- Without a trainer: heart rate appears; power shows `–`, the ratio `–` with "no source".
- With a trainer: all four widgets show values. The ratio shows "warming up" for about 8 s, then a value.
- Take the sensor off (or move out of range): the heart-rate widget shows "no signal" or "disconnected" while power stays live, and the ratio follows.

Record the sensor model, its notification interval (count the updates over 30 s) and the time from taking it off until "no signal". Without hardware the same composition runs in `tests/features/apps/ride-with-heart-rate.feature` with the `simulated-ride` fixture (`SIM KICKR` and `SIM HRM`).
