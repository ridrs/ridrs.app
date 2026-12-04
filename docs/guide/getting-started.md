<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Getting Started

From a fresh clone to a ride: first headless, then in the native app, then with a phone as the Bluetooth link. Most of it works without any hardware.

## Install and Check

You need Node.js and pnpm. The checks need no Rust toolchain, no browser and no device.

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
```

- `pnpm lint` runs Biome, the architecture rules of `dependency-cruiser` and the link check of the documentation.
- `pnpm test` runs Vitest and Cucumber. Cucumber runs twice: first the Node scenarios, then the `@ui` scenarios (profile `ui`), which render the real shell and UI plugins into a headless DOM (happy-dom). The whole run takes several minutes.
- `cargo test` in `crates/ridrs-ble`, `crates/ridrs-bridge` and `crates/ridrs-media` runs the Rust tests: the native BLE layer, the bridge network, and media storage, resumable downloads and ZIP extraction.

## Headless

Start the headless composition root with the example ping-pong plugins. `Ctrl+C` stops and disposes every plugin.

```bash
pnpm --filter @ridrs/headless start -- --plugins tests/fixtures/plugins/ping-pong
```

**Live power and cadence without hardware**, from the simulated trainer `SIM KICKR`:

```bash
pnpm --filter @ridrs/headless start -- --plugins plugins --plugins tests/fixtures/plugins/simulated-trainer --disable transport-ble-noble
```

**With a real FTMS trainer** nearby and switched on (on macOS the terminal app needs Bluetooth permission):

```bash
pnpm --filter @ridrs/headless start -- --plugins plugins
```

The console shows `searching`, `connecting`, `connected`, then live power and cadence. Switching the trainer off shows `reconnecting` and unavailable values; `Ctrl+C` disconnects and exits with code 0. Headless rides are always flat on asphalt: the terrain comes from the UI's landscape, and there is no UI.

## The Native App

`apps/native` composes every plugin (bundled at build time), the in-process UI bridge and the shell in a Tauri WebView.

**Prerequisites:** Rust (`rustup`). For Android, the Android SDK and NDK (`ANDROID_HOME`, `NDK_HOME`, `JAVA_HOME`) and the Rust target `aarch64-linux-android`. For iOS, Xcode, `xcodegen` and CocoaPods.

```bash
pnpm --filter @ridrs/native tauri dev
```

```bash
pnpm --filter @ridrs/native tauri android dev
```

Press **Start ride** and pedal: power and cadence appear over the landscape. On Android the app asks for "Nearby devices" first; on macOS it asks for Bluetooth permission on first use.

- **Without hardware**, the same composition runs in the tests with the simulated trainer (`tests/features/apps/ride-in-native-app.feature`).
- **The frontend alone** also runs in a browser: `pnpm --filter @ridrs/native build`, then `pnpm --filter @ridrs/native exec vite preview`. Without Tauri there is no Bluetooth, so the widgets show dashes.
- **Checks with real hardware**, feature by feature: [manual checks](../testing/manual-checks/README.md).

## A Phone as the Bluetooth Link

When the computer running ridrs cannot reach the trainer (a Mac or TV far from the bike, flaky Bluetooth), a phone next to the bike runs the **ridrs companion**. It holds the Bluetooth link and forwards the raw traffic over the local network ([ble-bridge.md](../architecture/ble-bridge.md)).

```bash
pnpm --filter @ridrs/companion tauri android dev          # companion on a phone or emulator
pnpm --filter @ridrs/companion tauri android build --apk --debug --target aarch64
```

1. In ridrs, press **Use a companion phone** on the main screen. The app restarts with the bridge transport and shows a QR code.
2. On the phone, press **Scan ridrs QR code** and point it at the code. ridrs finds the phone in the same Wi-Fi and pairs by itself. Alternatively, enter the 6-digit code shown on the phone next to the companion that ridrs lists, and press **Pair**.
3. The pairing is kept: later starts connect by themselves. **Use this device's Bluetooth** switches back.

On Android the companion keeps the screen on and must stay open: with the screen off, Android cuts the app off the network. It asks for "Nearby devices" (Bluetooth) and for local network access.

**Developer companion with dummy trainers.** The developer build adds simulated FTMS trainers next to real Bluetooth, for manual tests of ridrs without hardware. Release builds contain none of this code.

```bash
pnpm --filter @ridrs/companion tauri android build --apk --debug --target aarch64 \
  --config '{"build":{"beforeBuildCommand":"pnpm build:dummy"}}'
```

| Profile | Behaviour |
|---|---|
| `steady` | 220 W, 92 rpm |
| `ramp` | 100 W, +10 W every 3 s |
| `dropout` | link lost after 20 s for 5 s |
| `malformed` | every 10th packet truncated |

Each dummy's power and cadence can also be set by hand in the panel (sliders with ±10 W and ±5 rpm).

**On the Android emulator**, mDNS does not cross the emulator's NAT to a ridrs on the host. Run ridrs in the same emulator instead, or check a companion from the host through a forwarded port (`adb forward tcp:47000 tcp:42229`): `pnpm --filter @ridrs/companion probe <host:port> <code>` pairs as ridrs does and prints the trainer's notifications.

**The release companion** on a real phone (build, sign, install over `adb`): [release-companion-android.md](release-companion-android.md).

## Recordings

Every ride is recorded from **Start ride** to **Finish ride** and exported as a FIT file. The files are in `recordings/` in the app data directory:

| Host | Data directory |
|---|---|
| headless (macOS) | `~/Library/Application Support/ridrs` |
| headless (Linux) | `~/.local/share/ridrs` |
| headless, any OS | `$RIDRS_DATA_DIR` if set |
| native app | the app container's app data directory (`$APPDATA/recordings`, Tauri) |

`ride-<UTC start>-<session>.ridrs` is the recording ([format](../formats/ridrs-recording-v1.md)), `….fit` the FIT export, and `….ridrs.jsonl` a recording that is still open (recovered at the next start after a crash).

Inspect, replay and export a recording headless:

```bash
pnpm --filter @ridrs/headless start recording inspect ~/Library/Application\ Support/ridrs/recordings/ride-20261101T100000Z-3f2a9c1d.ridrs
```

```bash
pnpm --filter @ridrs/headless start recording replay <file.ridrs> --json
```

```bash
pnpm --filter @ridrs/headless start recording export-fit <file.ridrs> -o ride.fit
```

`replay` runs the recorded bytes and rider input through the **current** plugins on a virtual clock. It reports differences in configuration and versions, the compared streams, and "identical" or the first difference (exit code 0 identical, 1 different, 2 error). `-p <dir>` chooses the plugin directories (default `plugins`).

`pnpm check:native-bundle` builds the native app and checks that its bundle contains neither the Garmin FIT SDK (used only to validate in tests, [ADR 0034](../decisions/0034-fit-own-encoder-sdk-validation-only.md)) nor the Node storage provider.

## Next

- [Repository map](repository-map.md): what every folder holds.
- [Architecture](../architecture/): how the core, the data layers, the physics and the UI work.
- [How ridrs grew](../history.md): the phases, and what each one added.
- The web applications: [web/README.md](../../web/README.md).
