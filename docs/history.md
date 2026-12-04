<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# How ridrs Grew

ridrs was built in phases. Each phase ended with a use case that runs through the real architecture, and each built on the one before (rules 8 and 9 in [`AGENTS.md`](../AGENTS.md)). After phase 10, the work continued in briefs and workstreams. This page tells the story; how things work today is in the [architecture](architecture/) pages, and why in the [decisions](decisions/).

| Phase | Date | Use case |
|---|---|---|
| [1](#phase-1-the-application-core) | 2026-11-01 | A headless plugin host with contracts, capabilities and an event bus |
| [2](#phase-2-a-real-trainer) | 2026-11-01 | Live power and cadence from a real FTMS trainer, headless |
| [3](#phase-3-the-native-app) | 2026-11-01 | Start a ride in the native app and see power and cadence |
| [3b](#phase-3b-the-companion-bridge) | 2026-11-02 | A phone next to the bike holds the Bluetooth link |
| [4](#phase-4-heart-rate-and-values-at-different-rates) | 2026-11-02 | Heart rate, and values that arrive at different rates |
| [5](#phase-5-virtual-speed) | 2026-11-02 | Measured power moves a virtual rider |
| [6](#phase-6-climbs-and-descents) | 2026-11-02 | The same power gives a different speed uphill |
| [7](#phase-7-smooth-rendering) | 2026-11-02 | The GUI renders at the display's rate, the physics at 100 Hz |
| [9](#phase-9-recording-replay-and-fit-export) | 2026-11-03 | Every ride is recorded, replays identically and exports to FIT |
| [10](#phase-10-the-landscape-as-a-sensor) | 2026-11-04 | The road the rider sees is the road the physics rides |
| [8](#phase-8-trainer-control) | 2026-11-05 | ridrs drives the trainer: gradient, virtual gears, ERG |

## Phase 1: The Application Core

A contract-driven plugin host, headless from the start: plugin discovery and manifests, capability resolution, lifecycle, diagnostics and a typed event bus. The rules that still hold were set here: test first with Cucumber, libraries over own utilities, plugins only talk through contracts. See [core.md](architecture/core.md) and [ADR 0001](decisions/0001-workspace-and-runtime-tsx-pnpm.md) to [ADR 0012](decisions/0012-ftms-parser-dataview.md).

## Phase 2: A Real Trainer

ridrs connects to a real FTMS trainer over Bluetooth ([ADR 0009](decisions/0009-ble-noble-optional-native.md)), decodes its Indoor Bike Data ([ADR 0012](decisions/0012-ftms-parser-dataview.md)) and shows live power and cadence on the console, reconnecting by itself ([ADR 0010](decisions/0010-reconnect-p-retry.md)). Simulated devices make the same composition testable without hardware. See [devices-and-metrics.md](architecture/devices-and-metrics.md).

## Phase 3: The Native App

The native app on Tauri 2 runs the core, the plugins and the GUI in one WebView process ([ADR 0013](decisions/0013-native-app-tauri.md)), with UI plugins in React ([ADR 0014](decisions/0014-ui-react.md)) and UI scenarios in a headless DOM ([ADR 0015](decisions/0015-ui-tests-happy-dom.md)). Press **Start ride**, pedal: power and cadence appear on the screen. See [ui-and-activity.md](architecture/ui-and-activity.md).

## Phase 3b: The Companion Bridge

When the device running ridrs cannot reach the trainer (a Mac or TV far from the bike, flaky Bluetooth), a phone next to the bike runs the **ridrs companion** ([ADR 0018](decisions/0018-companion-app-tauri-mobile.md)). It connects to the trainer and forwards raw Bluetooth traffic to ridrs over the local network ([ADR 0019](decisions/0019-bridge-network-tokio-tungstenite-mdns-sd.md)). Device plugins in ridrs decode the bytes as usual. Pairing is by QR code ([ADR 0021](decisions/0021-qr-pairing-uqr-barcode-scanner.md)) or a 6-digit code, and is kept. See [ble-bridge.md](architecture/ble-bridge.md).

## Phase 4: Heart Rate and Values at Different Rates

The app also connects to a Bluetooth heart-rate sensor (strap or band, Heart Rate Service `0x180D`) and shows four HUD widgets: power, cadence, heart rate and the power-to-heart-rate ratio (10 s averages, W/bpm). Each source is flagged "no signal" after a silence that fits its own rate: about 2 s for a 4 Hz trainer, 8–10 s for a heart-rate sensor. See [temporal-data-layer.md](architecture/temporal-data-layer.md), [ADR 0023](decisions/0023-temporal-model-and-defaults.md) and [ADR 0025](decisions/0025-shared-device-and-metric-packages.md).

## Phase 5: Virtual Speed

Measured power moves a virtual rider (75 kg, bicycle 10 kg, flat road, still air). The HUD shows its speed (km/h) and distance (km). At a steady 200 W the speed reaches about 22 km/h after 10 s and settles near 34.2 km/h after about a minute. The physics runs at a fixed 100 Hz from the power the temporal data layer reports for each step time; it never invents power. See [physics.md](architecture/physics.md) and [ADR 0026](decisions/0026-physics-model-and-fixed-step.md).

## Phase 6: Climbs and Descents

The virtual rider rides a built-in demo course: 2 km flat, 1 km at 5 %, 500 m flat, 1 km at −5 %, then flat. Gravity opposes the rider uphill and pushes them downhill; air density comes from `physics-environment`. The HUD shows the current gradient. At a steady 200 W the speed settles near 34.2 km/h on the flat, about 14.9 km/h on the climb and about 57.9 km/h on the descent. Without pedalling the rider keeps rolling downhill but comes to rest on a climb and stays there. The physics grew only by adding plugins behind the existing capabilities. See [physics.md](architecture/physics.md) and [ADR 0027](decisions/0027-road-gradient-and-environment.md).

## Phase 7: Smooth Rendering

The GUI renders on its own clock at the display's refresh rate while the physics keeps its fixed 100 Hz. The engine streams every step in batches of five (50 ms); the landscape shows the physics 60 ms in the past, interpolated between the two neighbouring steps, so the road markings move smoothly. Rendering never drives or changes the simulation: speed, distance and gradient are exactly those of phase 6. See [presentation.md](architecture/presentation.md) and [ADR 0028](decisions/0028-presentation-and-render-clock.md).

## Phase 9: Recording, Replay and FIT Export

Every ride is recorded from "Start ride" to "Finish ride": every event, every diagnostic and the raw device bytes, with a minute of pre-roll and a configuration snapshot ([ADR 0029](decisions/0029-recording-format-ridrs-v1.md), [ADR 0036](decisions/0036-config-snapshot-capability.md)). Each ride is also exported as a FIT file, written by ridrs' own encoder; the official Garmin FIT SDK only validates the files in the tests ([ADR 0034](decisions/0034-fit-own-encoder-sdk-validation-only.md)). A replay runs the recorded bytes and rider input through the current plugins on a virtual clock and reports "identical" or the first difference ([ADR 0032](decisions/0032-replay-virtual-clock.md), [ADR 0033](decisions/0033-replay-diff-microdiff.md)).

The phase also made time deterministic: the host runs on logical time with one queue for external inputs, so a recording made on real timers replays identically ([ADR 0039](decisions/0039-deterministic-time-and-scheduling.md)). See [recording-and-replay.md](architecture/recording-and-replay.md), [time-and-scheduling.md](architecture/time-and-scheduling.md) and [fit-export.md](architecture/fit-export.md).

## Phase 10: The Landscape as a Sensor

The landscape lives in the UI: `ui-landscape-demo` draws it and reports the terrain 20 m ahead of what it shows, sampled every metre. A driver (`world-driver-ui`) validates it, and the spatial data layer (`@ridrs/spatial`) holds it for the physics, which keeps the distance itself. The surface alternates every 500 m between asphalt and gravel; gravel doubles the rolling resistance, so 200 W settle near 32.2 km/h there instead of 34.2 km/h. Data never reaches the physics by event: it reads its inputs through readers. See [spatial.md](architecture/spatial.md), [world-plugins.md](architecture/world-plugins.md), [ADR 0043](decisions/0043-terrain-preview-by-event.md) and [ADR 0044](decisions/0044-ui-landscape-as-world-sensor-and-spatial-layer.md).

## Phase 8: Trainer Control

With an FTMS trainer that offers a control point (a KICKR CORE, say), ridrs takes control on connecting and drives its resistance ([ADR 0056](decisions/0056-ftms-trainer-control.md)):

- **Free ride:** the trainer gets harder uphill and easier downhill, following the landscape, and gravel feels heavier.
- **Virtual shifting:** the Zwift Ride's shift buttons change one of 24 virtual gears (from 34 × 34 to 53 × 11 on a real 34 × 14). A harder gear makes the same cadence harder; the virtual speed still comes from the measured power ([ADR 0054](decisions/0054-trainer-load-and-virtual-gear-formula.md), [ADR 0055](decisions/0055-virtual-gears-and-never-stale-series.md)).
- **ERG:** the target power is held by the trainer, set with the arrow keys or the Zwift Ride's power-up buttons.
- Through the companion, trainer control needs bridge protocol 1.3 ([ADR 0052](decisions/0052-ble-write-with-response-read-and-indications.md)).

See [trainer-control.md](architecture/trainer-control.md).

## After the Phases

From 2026-11-05 the work continued in briefs and workstreams, each with its ADRs:

- **Persistence and recovery:** the persistence domains ([ADR 0052](decisions/0052-persistence-domains-and-plan.md)), secrets in an encrypted app file ([ADR 0053](decisions/0053-secrets-in-an-encrypted-app-file.md)), the recording as the session journal ([ADR 0055](decisions/0055-the-recording-is-the-session-journal.md)), pause and resume ([ADR 0056](decisions/0056-pause-and-resume-a-ride.md)) and continuing an interrupted ride ([ADR 0057](decisions/0057-continuing-an-interrupted-ride.md)).
- **App state and services beside the simulation bus:** ([ADR 0068](decisions/0068-app-state-and-services-beside-the-bus.md), [ADR 0069](decisions/0069-recording-devices-and-bridge-beside-the-bus.md)); see [app-state-and-services.md](architecture/app-state-and-services.md).
- **The main screen and the app's areas:** a layout by configuration ([ADR 0058](decisions/0058-main-screen-layout-by-configuration.md)), the areas as a preview ([ADR 0059](decisions/0059-app-areas-as-a-clickable-preview.md)), one menu across the top ([ADR 0120](decisions/0120-one-menu-across-the-top-and-ride-as-the-main-screen.md)), the next ride as a tile ([ADR 0123](decisions/0123-the-next-ride-as-a-tile-filled-by-the-plan.md)).
- **The garage:** one virtual bicycle, frozen for a ride ([ADR 0060](decisions/0060-equipment-garage-and-the-frozen-bicycle.md)), the garage as a studio ([ADR 0126](decisions/0126-the-garage-as-a-studio.md)), the drivetrain editor and choice ([ADR 0127](decisions/0127-a-drivetrain-editor-inside-the-garage.md), [ADR 0128](decisions/0128-choosing-the-drivetrain.md), [ADR 0138](decisions/0138-gear-suitability-in-the-drivetrain-editor.md)).
- **Video routes:** frames chosen by the render clock ([ADR 0061](decisions/0061-video-frames-chosen-by-the-render-clock.md)), smooth video time from the GPX track ([ADR 0062](decisions/0062-smooth-video-time-from-the-gpx-track.md), [ADR 0063](decisions/0063-plausible-gpx-track-before-the-video-time.md)), own `.ride` packages ([ADR 0090](decisions/0090-own-video-packages-picked-in-rust.md), [ADR 0094](decisions/0094-video-routes-stored-as-ride-packages.md), [ADR 0095](decisions/0095-video-packages-without-video.md)), HDR ([ADR 0091](decisions/0091-hdr-video-on-a-webgpu-canvas.md)), routes from ridrs Scenic ([ADR 0103](decisions/0103-video-routes-from-ridrs-scenic.md)), refined stretches ([ADR 0109](decisions/0109-refined-stretches-beside-a-routes-video.md), [ADR 0110](decisions/0110-refining-a-route-after-its-download.md)), reading far ahead in a worker ([ADR 0143](decisions/0143-route-video-read-ahead-in-a-worker-and-frames-timed-for-the-display.md)) and a native video layer on the Mac ([ADR 0144](decisions/0144-route-video-shown-by-a-native-layer-on-the-mac.md)).
- **Structured workouts:** one canonical format without loss ([ADR 0081](decisions/0081-canonical-workout-format.md)), FIT workouts ([ADR 0084](decisions/0084-own-fit-decoder.md)), the built-in catalogue ([ADR 0086](decisions/0086-built-in-workout-catalogue.md)), the workout player ([ADR 0088](decisions/0088-workout-player-derives-the-target-power.md)), halting while the rider cannot hold the target ([ADR 0113](decisions/0113-the-workout-halts-while-the-rider-cannot-hold-its-target.md)).
- **Training platforms:** intervals.icu with OAuth and PKCE ([ADR 0048](decisions/0048-intervals-icu-connection-and-training-plan.md), [ADR 0087](decisions/0087-calendar-sync-with-content-intervals-icu.md)), the relay and mailbox ([ADR 0079](decisions/0079-relay-and-mailbox-client.md)), Strava ([ADR 0116](decisions/0116-strava-integration-and-upload-targets.md)).
- **Riding with keyboard and controller:** arrow-key navigation ([ADR 0045](decisions/0045-keyboard-navigation-tabbable.md)), the ride path without a pointer ([ADR 0080](decisions/0080-ride-path-and-workbench.md)), controller buttons as keys ([ADR 0098](decisions/0098-controller-buttons-as-keys.md)), 2D spatial navigation ([ADR 0107](decisions/0107-spatial-navigation-modality-and-fullscreen-cursor.md)).
- **More of the trainer:** the Zwift Ride as one device ([ADR 0089](decisions/0089-a-device-made-of-several-parts.md)), trainer-side virtual shifting ([ADR 0134](decisions/0134-trainer-side-virtual-shifting-over-the-zwift-protocol.md)), the virtual freewheel ([ADR 0135](decisions/0135-virtual-freewheel-and-its-parameters.md)).
- **The look and the language:** the Kinetic look ([ADR 0074](decisions/0074-the-kinetic-look.md)), [one design language](design/unified/README.md), the interface in English and German ([ADR 0072](decisions/0072-user-interface-in-english-and-german.md)).
- **Plugins the rider switches, installs and removes** ([ADR 0106](decisions/0106-plugins-the-rider-switches-installs-and-removes.md)), and **background jobs** ([ADR 0114](decisions/0114-background-jobs.md)).
