<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Physics at 100 Hz, Rendering at the Display's Rate

## What Riders Get

- **A speed that follows from the rider's power.** ridrs computes the speed from the measured watts, the mass of the rider and the bicycle, gravity, rolling resistance and air. The speed does not come from the trainer's flywheel, also not in ERG or when the trainer shifts by itself ([ADR 0149](../decisions/0149-the-ride-speed-always-from-the-physics.md)).
- **Climbs that feel like climbs.** 200 W gives about 34 km/h on flat asphalt, 32 km/h on flat gravel and 15 km/h on a 5 % climb. Downhill without pedalling, the rider rolls to about 50 km/h on −5 %.
- **The rider's own bicycle and weight.** The bicycle chosen in the garage and the athlete's weight are frozen when the ride starts and recorded with it.
- **Smooth motion on any display.** The road, the video and the speed move once per display frame, at 60 Hz or 144 Hz. The frame rate never changes the ride: the same power gives the same speed and distance.

## Why It Is Hard

- **Sensors and simulations live in different times.** A trainer reports power about four times a second, at irregular moments. A simulation needs a value at each of its own steps. Most apps simply use the last packet, so the result depends on when packets happen to arrive.
- **The host is not a real-time system.** Timers fire late, a laptop gets busy, a browser tab is throttled. A step that runs late must still compute the same result.
- **The display rate is not the simulation rate.** A screen at 60 Hz or 144 Hz needs a state per frame. Rendering must not drive the physics, or the ride depends on the graphics card.
- **The models must stay replaceable.** Wind, tyres, drafting and new surfaces come later. Each should be one more plugin, not a change to the engine.

## How ridrs Solves It

**A fixed step that asks for its inputs** ([physics](../architecture/physics.md), [ADR 0026](../decisions/0026-physics-model-and-fixed-step.md)):
- `physics-engine` runs a step every 10 ms of logical time. Step `n` is at `t₀ + 10 · n`, computed from the index, never by repeated addition.
- Each step is a task at its planned time. A late host runs the overdue steps in order, and each still sees its planned time ([every ride replays identically](deterministic-replay.md)).
- The physics never waits for sensor events. It asks the [data layers](data-layers.md) for the power at the step's time and for the road at the rider's distance. A unit test over every `plugins/physics-*` checks that they subscribe to lifecycle events only.

**One plugin per model, behind a capability:**

```text
physics-engine ── the step clock, the only physics plugin with a timer
   │ motion.advance(previous, t)
   ▼
physics-virtual-speed ── semi-implicit Euler: drive force, acceleration, speed, distance
   ├─ physics-powertrain          rider power at t → wheel power
   ├─ physics-total-resistance    the signed sum of every physics.resistance
   │    ├─ physics-rolling-resistance   Crr · surface factor · m · g · cos θ
   │    ├─ physics-aerodynamics         ½ · ρ · CdA · v · |v|
   │    └─ physics-gravity-resistance   m · g · sin θ
   ├─ physics-bicycle · physics-rider · physics-environment   (parameters)
   └─ spatial.terrain             gradient and surface at the rider's distance
```

- The sum knows no concrete resistance, and the engine knows only `physics.motion`. Phase 6 added gravity and the road without changing `physics-engine` or `physics-total-resistance`.
- Every force of a step uses the same road sample and the same speed, computed once by the integrator. The state reports the breakdown, so every force can be inspected.
- A failing contributor or a non-finite value stops the ride's physics with one `physics-step-failed` diagnostic naming the plugin. The host, the metrics and the UI keep running.

**Rendering reads, never drives** ([presentation](../architecture/presentation.md), [ADR 0028](../decisions/0028-presentation-and-render-clock.md)):
- The engine streams every step in batches of five. A UI plugin keeps two seconds of them and asks for the state at each frame's time.
- The frame is shown 150 ms in the past and interpolated between the two steps around it ([ADR 0124](../decisions/0124-a-render-delay-of-150-ms.md)). Nothing is extrapolated, and a gap is held, never bridged.
- One frame clock per app, created by the shell, drives every frame-driven plugin with the same frame time.
- The presentation has no way to publish. A repository test checks that no UI manifest publishes a `physics.*` event.

**The road comes from what the rider sees.** The landscape or the route video reports the terrain ahead. A driver validates it and enters it as an input, so the road the physics rides is the road on the screen ([data layers](data-layers.md)).

## Measured

- **Speeds,** checked step by step in the scenarios with the default rider (75 kg, a 10 kg bicycle, CdA 0.32 m², Crr 0.004):

  | Situation | Speed |
  |---|---|
  | 200 W, flat asphalt, after 10 s | about 22 km/h |
  | 200 W, flat asphalt, after a minute | 33.9 km/h |
  | 200 W, flat asphalt, settled | 34.2 km/h |
  | 200 W, flat gravel | 32.2 km/h |
  | 200 W, 5 % climb | 14.9 km/h |
  | No power, −5 % | 50.3 km/h |
  | 200 W, −5 % | 57.9 km/h |

- **The frame rate changes nothing:** 0, 30, 60 and 144 frames a second give the same speed and distance (`tests/features/presentation/render-clock.feature`).
- **Step times stay exact** over 360 000 steps (an hour), and a blocked host computes the same steps later, in chunks.
- **A rider at rest on a climb stays at rest** for 10 000 steps, without creeping.

## Try It

Headless, with a simulated trainer:

```bash
pnpm --filter @ridrs/headless start -- --plugins plugins --plugins tests/fixtures/plugins/simulated-trainer --disable transport-ble-noble
```

A headless ride is always flat asphalt: without a UI, no terrain arrives. In the native app, the demo landscape has a 5 % climb after 2 km, a −5 % descent after 3.5 km, and gravel every other 500 m. With real hardware: [manual checks](../testing/manual-checks/virtual-speed.md), [climbs and descents](../testing/manual-checks/climbs-and-descents.md), [smooth rendering](../testing/manual-checks/smooth-rendering.md).

## Further

- Architecture: [physics](../architecture/physics.md), [presentation](../architecture/presentation.md), [time and scheduling](../architecture/time-and-scheduling.md).
- Decisions:
  - [ADR 0026](../decisions/0026-physics-model-and-fixed-step.md): the model and the fixed step;
  - [ADR 0027](../decisions/0027-road-gradient-and-environment.md): gradient and environment;
  - [ADR 0028](../decisions/0028-presentation-and-render-clock.md): the render clock;
  - [ADR 0044](../decisions/0044-ui-landscape-as-world-sensor-and-spatial-layer.md): the landscape as a sensor;
  - [ADR 0060](../decisions/0060-equipment-garage-and-the-frozen-bicycle.md): the frozen bicycle;
  - [ADR 0124](../decisions/0124-a-render-delay-of-150-ms.md): the render delay.
- Code: `plugins/physics-*`, `packages/presentation/`, `packages/ui-shell/`.
