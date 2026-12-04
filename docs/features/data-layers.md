<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Values That Arrive at Their Own Rate

## What Riders Get

- **Numbers that belong together.** Power, cadence and heart rate are shown side by side, and a value derived from two of them, such as power over heart rate, divides values of the **same** moment.
- **"No signal" when it is true, not before.** A trainer that reports four times a second shows "no signal" after 2 s of silence; a heart-rate strap that reports once a second, after 8 s. A short Bluetooth hiccup does not blank the screen.
- **A ride that rolls on through gaps.** When a power packet is late, the physics keeps using a sensible value for a moment instead of stopping the rider.
- **The road on the screen is the road under the wheels.** The gradient and the surface the rider sees ahead are exactly what the physics rides.

## Why It Is Hard

- **Every source has its own rhythm.** A trainer sends about 4 Hz, a heart-rate strap 0.5–1 Hz, a controller only when a button is pressed. Rates drift, and packets come late, twice or not at all.
- **"The latest value" is not a value at a time.** Two latest values are usually from different moments. Dividing them, or feeding them to a simulation step, mixes times.
- **Fixed timeouts are wrong for someone.** A 3 s timeout is too slow for a 4 Hz trainer and too quick for a strap that skips a beat.
- **Estimation spreads.** If each plugin smooths, holds or extrapolates on its own, no two agree, and none can be replayed.
- **Distance is not time.** The road ahead belongs to the distance the rider has covered, not to a moment, and it must not go stale while the rider stands still.

## How ridrs Solves It

**Two interpolation layers, one place for all estimation.** Sensors reach drivers, drivers write series, and the physics only reads them ([AGENTS.md](../../AGENTS.md), rule 11):

```text
sensors          drivers                        interpolation layer               consumers
trainer, strap ► device plugins ► metric-*  ──► @ridrs/temporal  ── valueAt(t) ──► physics, derived metrics
landscape, video ► world-driver-ui ► spatial-terrain ► @ridrs/spatial ── valueAt(distance) ──► physics
```

Both layers are pure, deterministic code without a clock. Plugins never import them; they get writers and readers from the core, and `dependency-cruiser` enforces it.

**The temporal layer: values by time** ([temporal data layer](../architecture/temporal-data-layer.md), [ADR 0023](../decisions/0023-temporal-model-and-defaults.md)):
- **Each series learns its own rate,** as the median of its last 8 intervals. Outliers are ignored, and a sustained change of rate replaces the estimate.
- **Freshness follows the rate:** `delayed` after 1.5 intervals, `stale` after 8 intervals (between 2 s and 10 s), `disconnected` when the device is lost. The core keeps one deadline per series, its next transition, and no other timers.
- **A value at any time `t`,** labelled with how it came about: `measured`, `interpolated`, `held` or `extrapolated`, or `unavailable` with a reason. Nothing is ever interpolated or extrapolated across a disconnect.
- **The writer chooses the estimate, never the reader.** Power uses a damped trend: the recent slope runs on for one interval, then decays and holds after three. Cadence and heart rate hold their value, because pedalling stops abruptly and heart rate has no useful trend.
- **Time-aligned snapshots.** A derived metric gets one snapshot per measurement of any of its inputs, with every input at that measurement's time. Nobody waits for the slower source.
- **Averages by time, not by packet count,** in closed form over exactly the values above, so they do not depend on a sensor's rate. Unavailable time is excluded and reported as coverage.
- **Late measurements are rejected,** never inserted into the past: the current state never moves backwards ([ADR 0024](../decisions/0024-late-measurements-rejected.md)).

**The spatial layer: values by distance** ([spatial data layer](../architecture/spatial.md), [ADR 0044](../decisions/0044-ui-landscape-as-world-sensor-and-spatial-layer.md)):
- **The world is a sensor.** The landscape or the route video reports the terrain it shows ahead as a window of samples: a gradient and a surface every metre.
- **A driver validates every window** (origin, spacing, finite gradients within ±30 %, known surfaces, rising revisions) and enters a valid one as an input. A replay injects the recorded windows, so it needs no UI.
- **Per channel:** the gradient is interpolated linearly, the surface holds until the next sample. A window replaces the range it covers, and the terrain never goes stale at standstill.

## Measured

- **The damped trend,** from 180, 190, 200 and 210 W every 250 ms: 220 W one interval after the last packet, 226.32 W after two, 228.65 W after three and held there; stale 2 s after the last packet. The scenarios check these values.
- **Rates that fit:** a 4 Hz trainer is "no signal" after 2 s, a 1 Hz strap after 8 s; fewer than 4 measurements keep a fallback of 3 s.
- **IPC jitter does not matter:** native receive timestamps on Android jitter by about 23 ms (p95), far below the sensor intervals; the median absorbs it.
- **Every rule has a scenario:** `tests/features/temporal/` (the interval, value at a time, smoothing, late and duplicate measurements, snapshots), `tests/features/spatial/` and `tests/features/world/` (every rejection of a window).

## Try It

Without hardware, the simulated trainer feeds the temporal layer:

```bash
pnpm --filter @ridrs/headless start -- --plugins plugins --plugins tests/fixtures/plugins/simulated-trainer --disable transport-ble-noble
```

With a trainer and a heart-rate strap: [power and cadence](../testing/manual-checks/power-and-cadence.md), [heart rate](../testing/manual-checks/heart-rate.md).

## Further

- Architecture: [temporal data layer](../architecture/temporal-data-layer.md), [spatial data layer](../architecture/spatial.md), [world plugins](../architecture/world-plugins.md), [devices and metrics](../architecture/devices-and-metrics.md).
- Decisions:
  - [ADR 0022](../decisions/0022-statistics-simple-statistics.md): statistics;
  - [ADR 0023](../decisions/0023-temporal-model-and-defaults.md): the temporal model and its defaults;
  - [ADR 0024](../decisions/0024-late-measurements-rejected.md): late measurements;
  - [ADR 0043](../decisions/0043-terrain-preview-by-event.md): the terrain ahead as an input;
  - [ADR 0044](../decisions/0044-ui-landscape-as-world-sensor-and-spatial-layer.md): the landscape as a sensor and the spatial layer;
  - [ADR 0055](../decisions/0055-virtual-gears-and-never-stale-series.md): a series that never goes stale.
- Code: `packages/temporal/`, `packages/spatial/`, `packages/core/src/temporal-service.ts`, `packages/core/src/spatial-service.ts`, `plugins/world-driver-ui/`, `plugins/spatial-terrain/`.
