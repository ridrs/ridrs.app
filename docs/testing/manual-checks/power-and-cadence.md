<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Power and Cadence in the Native App

How the feature came about: [Phase 3 the native app](../../history.md#phase-3-the-native-app).

With a real FTMS trainer (run the app with `tauri dev` or `tauri android dev`, see [getting started](../../guide/getting-started.md#the-native-app)): press **Start ride**, pedal: power and cadence appear in the lower corners over the landscape. Switch the trainer off: both show `–` with "disconnected"; switch it on: values return. Press **Finish ride**: back to the main screen. The screen stays on while a ride runs. On Android the app asks for "Nearby devices" first. On macOS the app needs Bluetooth permission on first use.
