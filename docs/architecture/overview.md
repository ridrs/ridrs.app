<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Architecture Overview

ridrs is a small core and many plugins. The core resolves plugins, runs their work in turns of one logical time and carries their events; it knows no concrete plugin. Everything a rider sees or uses is a plugin: devices, physics, worlds, recording, training platforms, screens and widgets. This page is the map; the pages it links are the reference.

The native and companion shells and the four Rust crates share a [tested minimum compiler version](../decisions/0276-shared-rust-minimum.md). The [test recipe](../agents/environment.md#tests) covers both application locks and standalone library builds.

## The Layers of a Ride

```text
 sensors            trainer, strap, controller (Bluetooth, directly or over the companion phone)
                    world: the landscape or the route video, reporting the terrain ahead
    │
 transports         transport-ble-tauri · transport-ble-noble · transport-ble-bridge · world-driver-ui
    │                                     ▲ everything from outside enters as an input (ctx.inputs)
 drivers            device-* (decode bytes) · control-* (gears, ERG) · metric-* (one active source)
    │
 interpolation      @ridrs/temporal: values by time      @ridrs/spatial: values by distance
    │               (readers only)
 physics            physics-engine: one 10 ms step on the logical clock, one plugin per force
    │
 derived events     physics.state, trainer load, workout targets, trainer commands
    │
 rendering          UI plugins read and interpolate; they never write the simulation
 and devices        device-ftms-trainer tells the trainer what the physics says it should feel
```

The order is a rule ([AGENTS.md](../../AGENTS.md), rules 10 and 11): sensors → drivers → interpolation layer → physics. Physics plugins read input data only through readers and subscribe only to lifecycle events. Rendering reads and never drives; the frame rate reaches the physics only through the timing of inputs.

## Two Channels Beside Each Other

| Channel | Carries | Recorded | Reference |
|---|---|---|---|
| The event bus (`ctx.events`, `ctx.inputs`) | What a replay or a continued ride needs: rider input that changes the ride, device data, derived events | yes | [core](core.md), [time and scheduling](time-and-scheduling.md) |
| App state and services (`ctx.state`, `ctx.services`) | Accounts, catalogues, downloads, settings; requests such as download or upload | no | [app state and services](app-state-and-services.md) |

A value both need, such as the bicycle or the FTP, is kept as app state and enters the ride as an input when it starts ([AGENTS.md](../../AGENTS.md), rule 13).

## Runtimes

| Runtime | Composition root | What runs there |
|---|---|---|
| Headless (Node) | `apps/headless/src/main.ts` | the core and the plugins without a GUI; the recording CLI (inspect, replay, export) |
| Native app (Tauri: macOS, Android) | `apps/native/src/compose.ts` | the core, the plugins and the UI in one web view; Rust for Bluetooth, files, secrets and video |
| Companion (Tauri mobile) | `apps/companion/` | Bluetooth on a phone, forwarded raw over Wi-Fi; no simulation |
| Replay | `packages/replay/` | the recorded plugin set from today's code on a `ReplayClock`, minus the plugins that only do I/O |
| Scenarios | `tests/support/world.ts` | the real host with simulated devices, services and a headless DOM |

The core is runtime-neutral: it runs in Node and in the web view, and finds plugins through a port (folders or a bundled set).

## The Reference Pages

| Topic | Page |
|---|---|
| Plugins, manifests, capabilities, the event bus, lifecycle | [core](core.md) |
| Logical time, turns, the input queue, ids | [time and scheduling](time-and-scheduling.md) |
| App state and services beside the bus | [app state and services](app-state-and-services.md) |
| Bluetooth devices, links and metrics | [devices and metrics](devices-and-metrics.md) |
| The companion bridge | [ble-bridge](ble-bridge.md) |
| Values by time | [temporal data layer](temporal-data-layer.md) |
| Values by distance | [spatial data layer](spatial.md) |
| Sensors and drivers that feed the world | [world plugins](world-plugins.md) |
| The physics engine and its models | [physics](physics.md) |
| Trainer load, virtual gears, ERG, shifting by the trainer | [trainer control](trainer-control.md) |
| The render clock and interpolation | [presentation](presentation.md) |
| The shell, screens, slots, the activity, keyboard | [UI and activity](ui-and-activity.md) |
| The journal, replay and continuing a ride | [recording and replay](recording-and-replay.md) |
| FIT activity files | [FIT export](fit-export.md) |

## Topics Without a Reference Page Yet

These are described by their feature page and their decisions; a reference page follows when the topic needs one.

| Topic | Read |
|---|---|
| Video2GPX authoring | The [visual odometry solver](../decisions/0236-video2gpx-visual-odometry.md) registers image tracks to the matched road and computes frame poses in one pass. The [camera path](../decisions/0233-video2gpx-camera-path.md) supplies video time, station and camera positions to the [landscape preview](../decisions/0232-video2gpx-landscape-preview.md) and GPX export. [Individual frame poses](../decisions/0235-video2gpx-frame-poses.md) refine video projection. The road follows the mapped axis. The [coastline](../decisions/0245-video2gpx-coast.md) joins the cut banks, sea and near horizon when the preview loads. [Nearby OSM roads](../decisions/0243-video2gpx-streets.md) use laser cross sections and share the terrain mesh. The [optional camera step](../decisions/0256-video2gpx-camera-step.md) runs between route refinement and output. Both result grids and GPX share its fitted positions. The [tools view](../features/video2gpx.md#checking-the-camera-against-the-video) uses the pipeline version command to confirm startup imports and lists local elevation tiles independently of run readiness. The viewer always includes available side roads. The [distant landscape](../decisions/0247-video2gpx-distant-landscape.md) overlays surveyed and inferred scenery in the LiDAR view from a route-checked local cache. The [roof survey](../decisions/0248-video2gpx-roof-survey.md) fits absolute surface elevations before grounding buildings on the rendered terrain. [Multiple roof planes](../decisions/0249-video2gpx-roof-facets.md) share the same local datum and have separate window limits. |
| Video routes, refinement and the native video layer | [video routes](../features/video-routes.md), ADRs [0061](../decisions/0061-video-frames-chosen-by-the-render-clock.md), [0094](../decisions/0094-video-routes-stored-as-ride-packages.md), [0143](../decisions/0143-route-video-read-ahead-in-a-worker-and-frames-timed-for-the-display.md), [0144](../decisions/0144-route-video-shown-by-a-native-layer-on-the-mac.md), [0178](../decisions/0178-a-video-streamed-into-a-cache-on-the-device.md); format: [ride package](../formats/ridrs-ride-v1.md) |
| Structured workouts and the player | [structured workouts](../features/structured-workouts.md), [workout format](../formats/ridrs-workout-v1.md), ADRs [0081](../decisions/0081-canonical-workout-format.md), [0088](../decisions/0088-workout-player-derives-the-target-power.md), [0113](../decisions/0113-the-workout-halts-while-the-rider-cannot-hold-its-target.md) |
| Training platforms, data sources and the relay | [intervals.icu and Strava](../features/training-platforms.md), ADRs [0075](../decisions/0075-data-sources-for-the-athlete-profile-and-the-training-plan.md), [0078](../decisions/0078-drafts-for-external-data-sources-and-request-budget.md), [0079](../decisions/0079-relay-and-mailbox-client.md); the relay's [protocol](../../web/PROTOCOL.md) |
| Persistence: settings, user documents, secrets | ADRs [0052](../decisions/0052-persistence-domains-and-plan.md), [0053](../decisions/0053-secrets-in-an-encrypted-app-file.md), [0054](../decisions/0054-plugin-settings-and-remembered-devices.md) |
| The garage and drivetrains | [a garage with real drivetrains](../features/garage.md), ADRs [0060](../decisions/0060-equipment-garage-and-the-frozen-bicycle.md), [0128](../decisions/0128-choosing-the-drivetrain.md) |
| Plugins the rider installs, downloads, background jobs | ADRs [0105](../decisions/0105-a-downloader-for-each-kind-of-download.md), [0106](../decisions/0106-plugins-the-rider-switches-installs-and-removes.md), [0114](../decisions/0114-background-jobs.md) |

## Boundaries That Are Checked

- `dependency-cruiser` (`.dependency-cruiser.cjs`): who may import what, among them plugins only from contracts, the core runtime-neutral, only the physics engine with a timer, only device and transport plugins on Bluetooth, Garmin's FIT SDK only in tests.
- Biome: no wall-clock time and no timers in simulation code.
- Unit tests over the manifests: physics plugins subscribe to lifecycle events only, simulation plugins declare no app state or services, no UI publishes a `physics.*` event.
- The core at run time: changes to the simulation outside a turn fail with `outside-turn`; undeclared capabilities, state and services fail with their own codes.

More in [quality you can check](../features/quality.md).
