<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ridrs

An open-source indoor cycling platform: modular, headless first, deterministic. Ride real video routes and structured workouts on a smart trainer, on the Mac, on Android and beyond. Project page: [ridrs.app](https://ridrs.app).

![The Ride screen: a grid of real video routes, each with its name, distance, climbing and elevation profile](web/public/screens/ride.webp)

## What Makes ridrs Different

- **Every ride replays identically.** The simulation runs on logical time with one queue for every external input. A ride recorded on real timers replays identically through the current plugins, and the replay names the first difference if there is one ([more](docs/features/deterministic-replay.md)).
- **Physics at a fixed 100 Hz, rendering at the display's rate.** Measured power moves a virtual rider through gravity, rolling resistance and air. The GUI interpolates between physics steps and never drives them ([more](docs/features/physics.md)).
- **Values that arrive at their own rate.** A trainer reports several times a second, a heart-rate strap about once. Each source has its own freshness, and the physics asks for the value at each step time instead of waiting for events ([more](docs/features/data-layers.md)).
- **Video routes, timed for the display.** Route videos are read far ahead in a worker and, on the Mac, shown by a native layer with HDR. In the measurement on the Mac, 99 % of the frames due were shown ([more](docs/features/video-routes.md)).
- **The trainer follows the road.** Gradient and surface drive the trainer's resistance; 24 virtual gears with the Zwift Ride; ERG for workouts; real drivetrains from the garage ([more](docs/features/trainer-control.md), [garage](docs/features/garage.md)).
- **A phone as the Bluetooth link.** When the computer is too far from the bike, the companion app on a phone forwards the raw Bluetooth traffic over Wi-Fi, paired by QR code ([more](docs/features/companion-bridge.md)).
- **A track for videos without GPS.** video2gpx turns a ride video into a GPX track with the video's time, from the motion in the picture and the road network ([more](docs/features/video2gpx.md)).
- **Structured workouts without loss.** One canonical format reads ZWO, ERG, MRC, FIT, TCX and intervals.icu. Plans come from intervals.icu; rides go to intervals.icu and Strava as FIT files, written without Garmin's SDK ([workouts](docs/features/structured-workouts.md), [platforms](docs/features/training-platforms.md), [FIT](docs/features/fit-files.md)).
- **Everything is a plugin.** The core knows no concrete plugin; plugins only talk through contracts, and the boundaries are checked on every lint ([more](docs/features/plugin-architecture.md)).
- **No pointer needed on the bike.** Everything from pairing to saving the ride works with arrow keys, Enter and Back, or a controller ([more](docs/features/keyboard-and-controller.md)).

## Quick Start

```bash
pnpm install
pnpm test
```

A ride without hardware, headless, with a simulated trainer:

```bash
pnpm --filter @ridrs/headless start -- --plugins plugins --plugins tests/fixtures/plugins/simulated-trainer --disable transport-ble-noble
```

The native app (needs Rust):

```bash
pnpm --filter @ridrs/native tauri dev
```

More, including Android, the companion phone and recordings: [getting started](docs/guide/getting-started.md).

## Where Next

- [Features](docs/features/README.md): what ridrs does and how, one page each.
- [The documentation](docs/README.md): guides, architecture, decisions, formats.
- [Repository map](docs/guide/repository-map.md): apps, packages, plugins and crates.
- [How ridrs grew](docs/history.md): phase by phase.
- [Quality you can check](docs/features/quality.md): how ridrs is tested and what the checks enforce.
- Working with an AI agent: [AGENTS.md](AGENTS.md).

## License

Code is `AGPL-3.0-or-later`, the plugin contracts `Apache-2.0`, the documentation `CC-BY-SA-4.0`. Third-party content keeps its own license. Details: [LICENSING.md](LICENSING.md).
