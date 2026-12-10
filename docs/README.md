<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# The ridrs Documentation

Where to find what. The structure and its reasons are in [ADR 0145](decisions/0145-documentation-for-developers-and-for-agents.md).

## Start Here

- [Getting started](guide/getting-started.md): install, run headless, run the native app, use a phone as the Bluetooth link, read recordings.
- [Repository map](guide/repository-map.md): what every app, package, plugin and crate is.
- [How ridrs grew](history.md): the phases and the workstreams after them, with their decisions.

## What ridrs Does

[Features](features/README.md), one page each: [deterministic replay](features/deterministic-replay.md), [video routes](features/video-routes.md), [video2gpx](features/video2gpx.md), [trainer control](features/trainer-control.md), [the companion bridge](features/companion-bridge.md), [physics](features/physics.md), [the data layers](features/data-layers.md), [structured workouts](features/structured-workouts.md), [FIT files](features/fit-files.md), [the plugin architecture](features/plugin-architecture.md), [training platforms](features/training-platforms.md), [keyboard and controller](features/keyboard-and-controller.md), [the garage](features/garage.md) and [quality](features/quality.md).

## How It Works

Start with the [architecture overview](architecture/overview.md): the layers of a ride, the two channels, the runtimes and the checked boundaries. The reference pages, by topic:

| Topic | Pages |
|---|---|
| The core | [core.md](architecture/core.md): plugins, manifests, capabilities, the event bus. [app-state-and-services.md](architecture/app-state-and-services.md): app state and commands beside the simulation bus. |
| Time | [time-and-scheduling.md](architecture/time-and-scheduling.md): logical time, the turn queue, determinism. |
| Devices | [devices-and-metrics.md](architecture/devices-and-metrics.md): Bluetooth devices and metrics. [ble-bridge.md](architecture/ble-bridge.md): the companion bridge. [trainer-control.md](architecture/trainer-control.md): gradient, virtual gears, ERG. |
| Data layers | [temporal-data-layer.md](architecture/temporal-data-layer.md): values at different rates, freshness. [spatial.md](architecture/spatial.md): values by distance, the road ahead. |
| The world | [world-plugins.md](architecture/world-plugins.md): sensors and drivers that feed the world. |
| Physics | [physics.md](architecture/physics.md): the engine and its models. |
| Rendering and UI | [presentation.md](architecture/presentation.md): the render clock and interpolation. [ui-and-activity.md](architecture/ui-and-activity.md): the shell, screens, slots and the activity. [The design language](design/unified/README.md). |
| Recordings | [recording-and-replay.md](architecture/recording-and-replay.md), [fit-export.md](architecture/fit-export.md) |

## Reference

- [Decisions](decisions/README.md): every Architecture Decision Record, with its status.
- [File formats](formats/): the [recording](formats/ridrs-recording-v1.md), the [ride package](formats/ridrs-ride-v1.md), the [workout](formats/ridrs-workout-v1.md) the [Scenic catalogue](formats/scenic-ride-catalog-v1.md), the [route terrain](formats/ridrs-route-terrain-v1.md) and the [route world](formats/ridrs-route-world-v1.md).
- [Research](research/): the [freewheel parameter study](research/freewheel-parameter-study.md) the [descent pedalling study](research/descent-pedalling-study.md) and the [study of smooth GPX routes](research/smooth-gpx-routes-study.md).
- [Manual checks](testing/manual-checks/README.md): what to check with real hardware, and what to record.
- [Ideas](ideas/): proposals before their ADRs; each states its status at the top.
- [Archive](archive/README.md): drafts that later work replaced.

## Elsewhere in the Repository

- [video2gpx](../apps/video2gpx/README.md): GPX tracks from ride videos, with its own [documentation](../apps/video2gpx/docs/README.md).
- [web](../web/README.md): the project page, the relay and mailbox ([protocol](../web/PROTOCOL.md)), [ridrs Scenic](../web/scenic/README.md) and the [workouts site](../web/workouts/README.md).
- [Licensing](../LICENSING.md): which license covers what.

## For Agents

[`AGENTS.md`](../AGENTS.md) and the [handbook for agents](agents/README.md): rules, workflow, recipes, the local environment and debugging.
