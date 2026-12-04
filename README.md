<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ridrs

**An open-source indoor cycling platform: modular, headless first, deterministic.** Ride real video routes and structured workouts on a smart trainer, on the Mac and on Android. Every ride can be replayed exactly, every feature is a plugin, and the numbers on these pages come from tests, studies and measurements.

Project page: [ridrs.app](https://ridrs.app) · Documentation: [docs/](docs/README.md) · Status: in active development, version 0.1.0, not yet released.

![The Ride screen of ridrs: a grid of real video routes, each with its name, distance, climbing and elevation profile](web/public/screens/ride.webp)

## What Riders Get

| Feature | In short |
|---|---|
| **[Video routes, timed for the display](docs/features/video-routes.md)** | Real ride videos whose speed follows the rider's, read far ahead and shown by a native HDR layer on the Mac. The largest jump in the picture's speed fell from 754 % to 6.3 %; 99 % of the frames due are shown. |
| **[The trainer follows the road](docs/features/trainer-control.md)** | Gradient and surface drive the trainer, virtual gears shift with a Zwift Ride, ERG holds the target power; on FTMS trainers and on trainers that shift by themselves. |
| **[A garage with real drivetrains](docs/features/garage.md)** | Eight groupset families from Shimano, SRAM and Campagnolo, each shifting the way the original does, frozen into each ride. |
| **[Structured workouts without loss](docs/features/structured-workouts.md)** | ZWO, ERG, MRC, FIT, TCX and intervals.icu in one canonical format, and a workout that halts and eases back in when the rider stops pedalling in ERG. |
| **[intervals.icu and Strava](docs/features/training-platforms.md)** | Plans in, rides out, no secret in the app, a request budget by design, and changes pushed through a sealed mailbox. |
| **[A phone as the Bluetooth link](docs/features/companion-bridge.md)** | The companion app forwards raw Bluetooth over Wi-Fi when the computer is far from the bike, paired by one QR scan. |
| **[No pointer needed on the bike](docs/features/keyboard-and-controller.md)** | From pairing to saving the ride, everything works with arrows, Enter and Back, or the controller on the handlebar. |
| **[video2gpx](docs/features/video2gpx.md)** | A GPX track with the video's time for ride videos without GPS, from the motion in the picture and the road network. |

## How It Is Built

| Foundation | In short |
|---|---|
| **[Every ride replays identically](docs/features/deterministic-replay.md)** | One logical time and one input queue: a ride recorded on real timers replays identically through today's code, and continues after a crash. |
| **[Physics at 100 Hz, rendering at the display's rate](docs/features/physics.md)** | Measured power moves a virtual rider in fixed steps, one plugin per force; 30, 60 or 144 frames a second give the same ride. |
| **[Values that arrive at their own rate](docs/features/data-layers.md)** | Every sensor's rate and freshness is learned; values are asked for at a time or a distance, never taken as "the latest". |
| **[FIT without Garmin's SDK](docs/features/fit-files.md)** | An own FIT encoder and decoder, checked against the official SDK in tests only, so ridrs stays open source. |
| **[Everything is a plugin](docs/features/plugin-architecture.md)** | More than a hundred plugins that talk only through contracts; the core knows none of them, and the boundaries are checked on every lint. |
| **[Quality you can check](docs/features/quality.md)** | Strict scenarios written first, simulated devices and services, rules enforced by code, and a decision record for every choice. |

All of them on one page: [features](docs/features/README.md).

## The Architecture in One Picture

```text
 sensors          trainer, heart-rate strap, controller · the world: landscape or route video
    │             (Bluetooth directly, or over the companion phone)
 drivers          decode the bytes, validate the world's terrain · everything from outside enters as an input
    │
 data layers      values by time (@ridrs/temporal) · values by distance (@ridrs/spatial)
    │
 physics          a 10 ms step on the logical clock, one plugin per force
    │
 derived events   speed and distance, trainer load, workout targets, trainer commands  ──►  the recording
    │
 rendering        UI plugins read and interpolate; they never drive the simulation
```

App state (accounts, catalogues, downloads) lives beside this bus and is never recorded. The whole map, with the runtimes and the checked boundaries: [architecture overview](docs/architecture/overview.md).

## Quick Start

You need Node.js and pnpm; the native app also needs Rust.

```bash
pnpm install
```

```bash
pnpm test
```

A ride without hardware, headless, with a simulated trainer:

```bash
pnpm --filter @ridrs/headless start -- --plugins plugins --plugins tests/fixtures/plugins/simulated-trainer --disable transport-ble-noble
```

The native app on the Mac:

```bash
pnpm --filter @ridrs/native tauri dev
```

Android, the companion phone, recordings and the data directories: [getting started](docs/guide/getting-started.md).

## Documentation

| Where | What |
|---|---|
| **Start here** | [Getting started](docs/guide/getting-started.md) · [repository map](docs/guide/repository-map.md) · [how ridrs grew](docs/history.md) |
| **What ridrs does** | [Features](docs/features/README.md): one page each, from what riders get to how it is measured |
| **How it works** | [Architecture overview](docs/architecture/overview.md) and the reference pages by topic |
| **Why it is so** | [Architecture Decision Records](docs/decisions/README.md), each with its status |
| **Reference** | [File formats](docs/formats/) · [research](docs/research/) · [manual checks with hardware](docs/testing/manual-checks/README.md) · [design language](docs/design/unified/README.md) |
| **Everything** | [The documentation map](docs/README.md) |
| **For AI agents** | [AGENTS.md](AGENTS.md): the standing rules, and the [handbook](docs/agents/README.md) with recipes, environment and debugging |

## In This Repository

| Folder | What it is |
|---|---|
| [`apps/`](docs/guide/repository-map.md#apps) | The headless CLI, the native app (Tauri: macOS, Android), the companion app and [video2gpx](apps/video2gpx/README.md) |
| [`packages/`](docs/guide/repository-map.md#packages) | The core, the contracts, the data layers, the recording, FIT, workouts, the UI shell |
| [`plugins/`](docs/guide/repository-map.md#plugins) | Devices, physics, worlds, recording, training platforms, screens and widgets |
| [`crates/`](docs/guide/repository-map.md#rust) | Rust: Bluetooth, the bridge, media, secrets |
| [`web/`](web/README.md) | The project page, the relay, [ridrs Scenic](web/scenic/README.md) and the [workouts site](web/workouts/README.md) |
| [`tests/`](docs/features/quality.md) | Cucumber scenarios, unit tests, simulated devices and services |

## Contributing

Every change starts with failing scenarios, keeps to the [standing engineering rules](AGENTS.md#standing-engineering-rules-all-phases), and is done only when `pnpm typecheck`, `pnpm lint` and `pnpm test` pass. How to add a plugin, a contract or a scenario: [recipes](docs/agents/recipes.md). Every new decision gets an ADR.

## License

Code is `AGPL-3.0-or-later` and the plugin contracts are `Apache-2.0`; independently developed plugins may choose their own licence where legally permissible. The documentation is `CC-BY-SA-4.0`, and third-party content keeps its own license. Details: [LICENSING.md](LICENSING.md).
