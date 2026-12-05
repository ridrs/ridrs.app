<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0113: The Workout Halts While the Rider Cannot Hold Its Target

Status: proposed on 2026-11-26, on the maintainer's request that a rider who stops pedalling in ERG get back into the workout. Concept and simulations: `plans/erg-wiederaufnahme.md`, section 0, and `experiments/erg-recovery/` (outside the repository).

## Context

In ERG the trainer holds the power, so the torque at the crank is power over cadence: as the cadence falls, the load grows. Who stops pedalling at 350 W, to drink or because the interval was too hard, has to push 80–170 Nm at 20–40 rpm to get going again. A tired rider cannot: in the simulation they stay at about 37 rpm and 270 W for good. The cadence below which a rider no longer gets back up is about 54 rpm for a tired rider at 350 W and 79 rpm for an exhausted one; at 50–100 W it is 3–15 rpm.

The trainer's reports (KICKR CORE, recordings of 2026-11-15 and 2026-12-01) are what the app has: 1 Hz; the power falls to 0 within a second of the last pedal stroke while the cadence stays at its old value for 2–3 s and then drops to 0; conversely, on the first pedal strokes after a stop the power rises at once while the reported cadence stays at 0 rpm (or 1–26 rpm) for 1–4 s; single reports of no cadence occur while pedalling on.

On a route with climbs (Amalfi, 2026-12-01), letting the trainer fall back to road simulation while halted demanded 250–380 W during 104–138 W recovery and cool-down steps (steep route gradients, virtual aero drag at speed, and invisible virtual shifts made during ERG), and starting the countdown ramp from that pedalled power ramped *down* from 300 W instead of easing in.

The maintainer decided against lowering the target and ramping it up while the workout's clock runs on: the step would be shortened, and the momentum of the ride lost.

## Decision

- **Only the workout halts; the ride goes on, and the trainer releases its brake.** While halted, the workout player publishes `workout.halt-changed` first and sets no target (`trainer.target-power: null`): `device-ftms-trainer` sends a zero-brake simulation (`windSpeed: 0, gradient: 0, crr: 0, cw: 0`) at once instead of the route's gradient and virtual gear, so spinning up is effortless even on a steep climb. A trainer that shifts by itself over the Zwift protocol (ADR 0134) gets the same flat road there (`zwift-simulation` with incline, Crr and CWa 0); its gear ratio stays, as shifts are ignored while halted. The step's time and distance stand, while the virtual bike rolls on according to the physics.
- **No phantom shifts in ERG.** While an ERG target is in force or the workout is halted, `control-virtual-gears` ignores shift inputs (while keeping button edge state), because the HUD hides the gear then.
- **When it halts**, in every step with a power target and only with both power and cadence: no power (below 25 W) in two reports in a row; or a spiral, below 45 rpm for 3 s while the power is below 85 % of the target or the cadence falls by 3 rpm/s or more.
- **How it runs again:** pedalling at 25 W or more for 2 s (after the 3 s stale-cadence window following the halt; coasting at 0 W never counts) starts a countdown of 5 s, during which the target rises from `min(goal, 100 W, pedalledWatts)` to the step's target — never above the step's target. It counts only at 55 rpm or more; below 55 rpm it waits without raising the load (and while `counted === 0`, active power keeps the countdown waiting across the trainer's 0-rpm wake-up lag). Once the ramp raised the load, after its first 2 s it ends below 30 rpm or with no power.
- **The target is never lowered.** However often the workout halts, it goes on at the step's full target. (Until 2026-12-03 a spiral within 60 s of a countdown lowered it by 5 %, down to 80 %; the maintainer does not want that: the workout is ridden as planned or the rider changes the intensity.)
- **The rider's pause stays apart.** Pausing stops the ride as before, halted or not. Back from a pause, with power and cadence, the workout waits for the first pedal strokes as after a stop. Leaving ERG while halted lets the workout run on at the rider's own load and sends the route's simulation load at once.
- **Where:** in the workout player (`plugins/workout-player/halt.ts`, pure), which owns the workout's clock and already reads power and cadence. It looks every 250 ms of the ride's clock and publishes `workout.halt-changed` (`running`, `halted`, `countdown` with `secondsLeft` and `waiting`) as a **derived** event before updating `trainer.target-power`, like the targets (ADR 0088): a replay computes both again and compares them. `device-ftms-trainer` and `control-virtual-gears` follow `workout.halt-changed` and `trainer.target-power` deterministically.
- **The HUD reads it:** the workout widget and the gauge HUD let the step's time stand and keep the gear hidden while halted; the middle of the screen says "Workout halted · pedal to go on", "Pedal faster · from 55 rpm" or "Going on in 3"; the target power widget keeps its place and says "Halted" or "Going on in 3"; the ERG button stays on.

## Consequences

- The load never follows the cadence back and forth: every decision waits longer than the chain report → app → trainer → rider (about 2–3 s), and the bands do not overlap (abort below 30 rpm, count at 55 rpm). A countdown that counted on time alone looped in the simulation for a rider at 35 rpm (10 aborts a minute) and resumed a tired rider at 40 rpm into the spiral.
- Simulated over 4 riders × 3 targets × 3 flywheels × 4 brakes × 2 latency chains: back on the target in 264 of 264 cases the rider can hold, also when they pedal on slowly; without the halt 114 of 264.
- From the first pedal stroke to the running workout takes about 10 s, 5 s of them the countdown: 1 Hz reports and the start check allow no less than about 3 s before it.
- A ride without a cadence never halts; a free ERG of the rider's own (`control-erg`, no workout) does not either: there is no workout clock to hold.
- Open, to measure on the KICKR CORE: how fast it switches between ERG and simulation, whether it ramps lowered ERG targets itself, its brake at a very low speed.
