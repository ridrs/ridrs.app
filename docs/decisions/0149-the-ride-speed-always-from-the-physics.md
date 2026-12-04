<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0149: The Ride's Speed Always Comes from the Physics, Not from the Trainer's Wheel

Status: accepted on 2026-12-04 by the maintainer. Supersedes the motion state of [ADR 0134](0134-trainer-side-virtual-shifting-over-the-zwift-protocol.md) ("where the virtual speed comes from") and the ramp onto the wheel of [ADR 0135](0135-virtual-freewheel-and-its-parameters.md).

## Context

Since ADR 0134 the ride followed the trainer's own wheel speed while the trainer shifted by itself: `physics-virtual-speed` took `metric.trainer-speed` as the speed (`followWheel`) and only integrated the distance. The idea was one inertia, the trainer's.

The ride of 2026-12-03 (Amalfi coast, 58.3 km, about 970 m up and down, workout in ERG, 160 W on average, 89.5 kg) showed 33.8 km/h on average. In ERG a Zwift Hub reported 9.6 m/s for 40 minutes without a change, climbs of 8 % included: in ERG the trainer's wheel is tied to cadence and gear, not to the road. The ride followed it at 34.6 km/h up 8 % at 165 W, with 17 N of drive force against 97 N of resistance and an acceleration of 0. Over the ERG part (47 km) the energy balance of the recorded forces is 870 kJ in and 1 299 kJ needed: 430 kJ that nobody pedalled. Integrated from the recorded power and the route's elevation, the same ride gives about 23 km/h.

In the stretches in simulation the balance holds, as the measurements of ADR 0135 expect: there the Hub simulates a bike of about the rider's mass, so following its wheel gave about what the integrator gives. Coasting and descending without the virtual freewheel, the study of ADR 0135 found the followed speed up to 50 km/h off the road's. The speed field of the Zwift riding data has no known unit and is read by plausibility (`judgeZwiftSpeed`).

## Decision

1. The ride's speed always comes from the rider's power and the road: `physics-virtual-speed` integrates, whoever shifts and in every trainer mode (simulation, Zwift simulation, ERG). It no longer reads `metric.trainer-speed`; `followWheel`, `wheelRampSeconds` and the ramp onto the wheel are gone from the app. The ride starts rolling only when the rider pedals (power or cadence), not on a wheel speed alone.
2. The trainer's wheel speed is still read, judged and published (`measurement.trainer-speed`, `metric.trainer-speed`, `trainer.zwift-data`) and recorded. The debug HUD shows it next to the ride's speed; its row "Trainer speed" (was "Speed source") says how it was read or why it is not trusted.
3. The freewheel study (`tests/research/freewheel/`) keeps `followWheel` as its model of mode 2 "off" before this decision (`follow-wheel.ts`), so that the results of ADR 0135 stay reproducible.

## Consequences

- ERG rides get the speed of their power on the road; a climb is slow and a descent fast, as in simulation.
- The speed no longer depends on a field whose unit is guessed, and one code path computes it in every mode.
- With the trainer shifting and the virtual freewheel off, the trainer's flywheel and the ride can drift apart while coasting, as they could before ADR 0134 in mode 1. The virtual freewheel answers it, as in ADR 0135; the debug HUD shows the gap.
- Recordings made before this decision replay with a different speed where they followed the wheel; ridrs keeps no replay compatibility across such changes yet ([recording-and-replay.md](../architecture/recording-and-replay.md)).
- Scenarios: `zwift-trainer-shifting.feature` ("The speed of the ride comes from the power, not from the trainer's wheel", and the same in ERG), `virtual-freewheel-trainer.feature` (continuity when switching the option, without a pull onto the wheel), `trainer-debug-hud.feature` (the renamed row).

## Open

- Whether, with the trainer shifting, its flywheel and the ride's speed agree well enough in simulation without the freewheel: the debug HUD shows both on the next real ride.
