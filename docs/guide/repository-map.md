<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Repository Map

ridrs is a pnpm monorepo. The core knows no concrete plugin; plugins talk only through the contracts in `@ridrs/contracts`. Apps compose the core, the plugins and a UI. Code is `AGPL-3.0-or-later` unless noted; the contracts that plugin authors build against are `Apache-2.0` ([LICENSING.md](../../LICENSING.md)).

## Apps

| Folder | Package | What it is |
|---|---|---|
| `apps/native/` | `@ridrs/native` | The app riders use: Tauri 2 for macOS, Android, iOS and Windows. Core, plugins and GUI run in one WebView process; plugins are bundled at build time. |
| `apps/companion/` | `@ridrs/companion` | Tauri 2 app for Android and iOS that forwards a phone's Bluetooth to ridrs over the local network ([ble-bridge.md](../architecture/ble-bridge.md)). |
| `apps/headless/` | `@ridrs/headless` | The headless composition root: rides without a GUI, and the `recording` CLI (inspect, replay, FIT export). |
| `apps/video2gpx/` | `video2gpx` | Desktop app (beta) that turns a road video without GPS into a GPX track whose timestamps match the video ([README](../../apps/video2gpx/README.md)). |

## Packages

**Contracts and core**

| Folder | Package | What it is |
|---|---|---|
| `packages/contracts/` | `@ridrs/contracts` (`Apache-2.0`) | The public plugin, manifest, event and capability contracts. Imports no internal package. |
| `packages/host-profiles/` | `@ridrs/host-profiles` | Shared host contracts and default plugin exclusions for the native app and CLI ([ADR 0258](../decisions/0258-host-contracts-and-plugin-profiles.md)). |
| `packages/core/` | `@ridrs/core` | Runtime-neutral core: plugin discovery, capability resolution, lifecycle, diagnostics, the typed event bus, the UI registry, app state and services, and the temporal data layer service `ctx.temporal`. Node-only adapters in `@ridrs/core/node` ([core.md](../architecture/core.md)). |
| `packages/temporal/` | `@ridrs/temporal` | Pure, deterministic math of the temporal data layer: sampling intervals, freshness, values at a time, damped trend, time-weighted averages ([temporal-data-layer.md](../architecture/temporal-data-layer.md)). |
| `packages/spatial/` | `@ridrs/spatial` | Pure, deterministic sampling by distance: windows of samples, interpolation, values ahead of the rider (`ctx.spatial`, [spatial.md](../architecture/spatial.md)). |

**Devices and Bluetooth**

| Folder | Package | What it is |
|---|---|---|
| `packages/ble-peripheral/`, `packages/metric-source/` | `@ridrs/ble-peripheral`, `@ridrs/metric-source` | Shared logic of the BLE device plugins and of the metric plugins ([devices-and-metrics.md](../architecture/devices-and-metrics.md)). |
| `packages/ble-tauri/` | `@ridrs/ble-tauri` | `BleCentral` on the native BLE commands. |
| `packages/ble-bridge/` | `@ridrs/ble-bridge` | The companion bridge protocol: pairing, GATT forwarding, heartbeat; both sides. |
| `packages/ble-simulator/` | `@ridrs/ble-simulator` | In-process BLE simulator and dummy devices, for tests and the developer companion. |

**Rides, recordings and workouts**

| Folder | Package | What it is |
|---|---|---|
| `packages/recording/` | `@ridrs/recording` | The ridrs recording format: writer, reader, recovery ([format](../formats/ridrs-recording-v1.md)). |
| `packages/replay/` | `@ridrs/replay` | Headless deterministic replay of a recording ([recording-and-replay.md](../architecture/recording-and-replay.md)). |
| `packages/fit/` | `@ridrs/fit` | Own FIT encoder and decoder for activities and workouts ([fit-export.md](../architecture/fit-export.md)). |
| `packages/workout/` | `@ridrs/workout` | The canonical workout format and its codecs (ZWO, ERG, MRC, FIT, TCX, intervals.icu), analysis and plans; pure and headless ([format](../formats/ridrs-workout-v1.md)). |
| `packages/ride/` | `@ridrs/ride` | The `.ride` package of a video route: control file, picture, plausible track, refined video stretches ([format](../formats/ridrs-ride-v1.md)). |
| `packages/remote-provider/` | `@ridrs/remote-provider` | Client of the relay and mailbox for providers such as intervals.icu and Strava: gateway and end-to-end encryption ([web/PROTOCOL.md](../../web/PROTOCOL.md)). |

**User interface**

| Folder | Package | What it is |
|---|---|---|
| `packages/ui-sdk/` | `@ridrs/ui-sdk` (`Apache-2.0`) | The client contract for UI plugins. |
| `packages/ui-shell/` | `@ridrs/ui-shell` | The shell that composes screens, slots and layouts ([ui-and-activity.md](../architecture/ui-and-activity.md)). |
| `packages/ui-bridge/` | `@ridrs/ui-bridge` | In-process bridge between the shell and the host. |
| `packages/presentation/` | `@ridrs/presentation` | Interpolated physics states and the frame clock for frame-driven UI ([presentation.md](../architecture/presentation.md)). |
| `packages/ui-preview/` | `@ridrs/ui-preview` | What the app's area plugins share, so that none imports another. |

**Tests**

| Folder | Package | What it is |
|---|---|---|
| `packages/testing/` | `@ridrs/testing` | Test harness: simulated Tauri bridge, simulated companion network. |

## Plugins

`plugins/` holds every production plugin, one folder each, with a `manifest.json` that is the single source of truth for its identity, types, provided and required capabilities ([plugins/README.md](../../plugins/README.md)). The folder prefixes group them by convention only:

| Prefix | What they do | Examples |
|---|---|---|
| `transport-`, `bridge-` | Bluetooth for Node, Tauri and the companion bridge | `transport-ble-noble`, `transport-ble-tauri`, `transport-ble-bridge` |
| `device-` | Decode devices | `device-ftms-trainer`, `device-heart-rate`, `device-zwift-ride` |
| `metric-` | Turn measurements into metrics | `metric-power`, `metric-cadence`, `metric-power-heart-rate-ratio` |
| `physics-` | The physics engine and its models | `physics-engine`, `physics-aerodynamics`, `physics-trainer-load` |
| `control-` | Drive the trainer | `control-erg`, `control-virtual-gears`, `control-freewheel` |
| `world-`, `spatial-`, `video-` | The world the rider rides: terrain, video routes | `world-driver-ui`, `spatial-terrain`, `video-source-scenic` |
| `activity-`, `recording-`, `export-`, `workout-` | The ride itself, its recording and export, structured workouts | `activity-session`, `recording-session`, `export-fit`, `workout-player` |
| `planner-`, `auth-`, `profile-`, `library-`, `history-` | Training platforms, the athlete, catalogues | `planner-intervals-icu`, `planner-strava`, `library-ridrs` |
| `storage-`, `data-`, `net-`, `files-`, `media-`, `process-` | Platform services for Node and Tauri | `storage-files-tauri`, `data-fetch-node`, `net-http-tauri` |
| `ui-` | Screens, the HUD, widgets and tiles | `ui-main-screen`, `ui-hud`, `ui-garage`, `ui-world-video` |

## Rust

`crates/` holds the Rust crates of the Tauri apps:

| Crate | What it is |
|---|---|
| `ridrs-ble` | Native BLE commands behind `ble.central` (scan, connect, subscribe, write) on `tauri-plugin-blec` |
| `ridrs-bridge` | The network half of the companion bridge: mDNS and WebSocket |
| `ridrs-media` | Large media on the device, resumable downloads and ZIP extraction |
| `ridrs-secrets` | `storage.secrets` without prompts: an encrypted app file on the desktop, the Keystore on Android |
| `vendor/` | Patched copies of third-party crates (`tauri-plugin-blec`) |

## Everything Else

| Folder | What it is |
|---|---|
| `tests/` | Executable Gherkin specifications (`features/`), step definitions (`steps/`), the test world (`support/`), fixture plugins (`fixtures/`) and unit tests |
| `docs/` | The documentation: [start here](../README.md) |
| `web/` | Cloudflare Workers: the project page [ridrs.app](https://ridrs.app), the relay and mailbox, ridrs Scenic and the workouts site ([web/README.md](../../web/README.md)) |
| `content/` | Third-party content with its own license: the catalogue of Van Gestel video rides (`CC-BY-NC-SA-4.0`) |
| `scripts/` | Repository tools: licenses, schemas, catalogues, the debug bridge client, bundle checks |
