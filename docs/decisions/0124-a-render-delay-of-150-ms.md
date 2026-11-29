<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0124: A Render Delay of 150 ms

Status: proposed on 2026-11-29, asked for by the maintainer after the Amalfi ride ("Yes, widen the slack"). Amends [ADR 0028](0028-presentation-and-render-clock.md) and the window numbers of [ADR 0044](0044-ui-landscape-as-world-sensor-and-spatial-layer.md).

## Context

The presentation shows the physics 60 ms in the past (ADR 0028): one batch (50 ms) plus one step. A batch is published every 50 ms, so the picture keeps moving only while every batch reaches the UI at most 10 ms late. After that the frame shows the newest sample (`held`): the picture stops, then jumps.

The physics, the host and the UI share one thread in the WebView (ADR 0028, "No Web Worker yet"). Once a second, more work runs on it: the trainer's notification and the measurements it brings, the trainer command, the recording's append (about 80 KB of JSON per second on the Amalfi ride, `RECORDING_DEFAULTS.flushIntervalMs`) and the HUD's updates. A physics wake behind that work by more than 10 ms holds the picture once a second.

On the Amalfi ride of 2026-11-29 the rider felt the picture pulse at about 1 Hz. The main cause was macOS Low Power Mode, which halves WebKit's `requestAnimationFrame` to 30 Hz and cannot be overridden from the app. The recording showed that the physics and the choice of frames were smooth. The 10 ms margin was a second, smaller weakness on the same path.

## Decision

- **`PRESENTATION_DEFAULTS.renderDelayMs` is 150 ms**: three batches. A batch may now arrive up to 100 ms late, two batch intervals, and the picture still moves between two steps (`interpolation.feature`, "A batch up to 100 ms late still moves the picture").
- Interpolation stays as it is: no extrapolation, `held` after the newest sample (ADR 0028).

## Consequences

- What is shown is 150 ms behind the simulation, and the first 150 ms of a ride show nothing. Neither is noticeable on a backdrop: a step of the rider's power changes the speed over seconds.
- **Terrain windows (ADR 0044):** the UI now sees the odometer about 170 ms behind the physics: 150 ms, plus up to one frame, plus less than a millisecond for the bridge. At 25 m/s that is 4.3 m. With 20 m windows republished below 10 m left as seen by the UI, at least 5.7 m are really left: 230 ms at 25 m/s, still more than the lag, but no longer four times it. A UI stall leaves the physics without a window from about 0.23 s at 25 m/s (before: 0.3 s). At 34 km/h the lag is 1.6 m and it stays at about 0.9 s.
- Scenarios whose frame times were 60 ms after the physics move by 90 ms; each keeps what it proves.
- Not measured: how late the batches really are in the running app on a ride. The held-frame share (`PhysicsPresentation.stats()`) would show it.
