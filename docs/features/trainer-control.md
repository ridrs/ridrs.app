<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# The Trainer Follows the Road

## What Riders Get

Open Settings → General → Trainer to choose who shifts. The explanation next to Virtual gears shows what the trainer is doing, including any fallback to ridrs. Selecting Trainer (Zwift) reveals the individual assist controls and their requirements.

- **Free ride:** the smart trainer gets harder uphill and easier downhill, following the route, and gravel feels heavier than asphalt.
- **Virtual gears:** 24 gears from the shift buttons of a Zwift Ride. With a bicycle from the garage, its own drivetrain instead, shifted the way its groupset shifts:
  - Shimano Di2;
  - SRAM AXS with its paddles;
  - Campagnolo;
  - one chainring;
  - single-speed.
- **ERG:** the trainer holds a target power at any cadence. The rider sets it with the arrow keys or the Zwift Ride's power-up buttons, and a workout sets it step by step.
- **Two ways to shift:** ridrs applies the gear over standard FTMS, or a trainer that speaks the Zwift protocol shifts by itself.
- **It keeps working:**
  - Through the [companion phone](companion-bridge.md) too.
  - When the trainer drops out, control comes back on its own.
  - A trainer that cannot be controlled stays a power and cadence sensor.

You can switch from a direct trainer connection to the paired phone and back during a ride. Select the other connection in Devices. Late readings and write failures from the earlier connection are ignored. The virtual freewheel preference stays saved when ridrs shifts and takes effect again with trainer-side shifting.

## Why It Is Hard

- **The physics and the trainer must agree.** The rider feels the trainer's brake, but the speed on the screen comes from ridrs' physics. When the two disagree, a climb feels wrong or the video runs away.
- **A virtual gear has no physical counterpart.** On a trainer with a fixed real gear, "shifting" must change how hard the same cadence feels, without changing the speed the physics computes from the measured power.
- **FTMS is narrow.** The simulation parameters are a gradient, rolling resistance and a wind coefficient, each in a fixed-size field. The obvious way to scale the aero term with the gear needs `cw · k³`, which overflows the 8-bit field in the high gears.
- **Trainers differ.** Some refuse commands, some lose indications, some only shift by themselves. Commands must be rate-limited and clamped, and refusals reported.
- **Bluetooth can stall.** On 2026-12-13 macOS stopped sending writes to a KICKR CORE after a burst of shifts; 250 commands piled up and neither shifting nor ERG reached the trainer for minutes, until the rider reconnected it.
- **A replay must still be identical,** without a trainer attached.

## How ridrs Solves It

**The physics says what the trainer should feel; the device plugin decides how to tell its trainer** ([trainer control](../architecture/trainer-control.md)).

- **Two loads per physics step.** After each step, `physics-trainer-load` computes the plain road (`resistance`) and the road with the virtual gear (`resistanceWithVirtualGear`) as FTMS simulation parameters. The physics never knows a trainer, and the loads never change the motion: speeds are bit-identical with and without the plugin.
- **The gear as an effective gradient.** The invariant is "same cadence, same crank torque". With `k` the virtual gear's ratio over the real one, it gives one closed formula ([ADR 0054](../decisions/0054-trainer-load-and-virtual-gear-formula.md)):

  `G' = k · (G + Crr) − Crr + ½ · cw · v² · (k − 1/k²) / (m · g)`

  Rolling resistance and wind stay as they are, so the flat still feels like the flat. The gradient is a signed 16-bit field with room to spare, and the device plugin clamps it to −10 … +20 %.
- **Virtual gears that never go stale.** The gear is a temporal series that holds its value ([ADR 0055](../decisions/0055-virtual-gears-and-never-stale-series.md)). Held shift buttons repeat on tasks of the logical clock, so even multi-shifts replay at the same times.
- **One writer.** Only `device-ftms-trainer` writes to the trainer, and `dependency-cruiser` enforces it. It:
  - reads the trainer's Feature bits and power range and takes control;
  - sends simulation parameters at most once a second, and only on change;
  - sends gear changes and ERG targets at once, at most four a second;
  - reports refusals and lost control ([ADR 0056](../decisions/0056-ftms-trainer-control.md));
  - keeps only the newest gear, road and target waiting while a write is under way, and reconnects the trainer by itself when a write hangs for 5 s ([ADR 0184](../decisions/0184-newest-trainer-command-wins-and-reconnect-on-a-stalled-write.md)).
- **Trainer-side shifting over the Zwift protocol** ([ADR 0134](../decisions/0134-trainer-side-virtual-shifting-over-the-zwift-protocol.md)):
  - ridrs sends the plain road, the gear ratio and the masses. The speed on the screen still comes from ridrs' physics, also in ERG ([ADR 0149](../decisions/0149-the-ride-speed-always-from-the-physics.md)).
  - Without an answer to the handshake, or after three failed writes, it falls back to FTMS and says so.
- **A virtual freewheel** (optional, with trainer-side shifting). When the pedals are slower than the bike, the rider coasts: gravity, rolling and air resistance only, at the lowest load. The real load comes back over 3 s once the pedals catch up ([ADR 0135](../decisions/0135-virtual-freewheel-and-its-parameters.md)).
- **Workouts that wait for the rider.** When the rider cannot hold a step's target, the workout halts and the trainer is released to a zero-brake simulation. Then a countdown ramps the target back up ([ADR 0113](../decisions/0113-the-workout-halts-while-the-rider-cannot-hold-its-target.md)).
- **Deterministic.** Every trainer command is decided in a turn from inputs and derived events. A replay without a trainer publishes the same commands, and they are compared ([every ride replays identically](deterministic-replay.md)).

## Measured

- **The gear formula,** checked in unit tests for gears 1, 12 and 24. A worked value: gear 16 on 5 % at 4 m/s and 85 kg gives `G' = 0.05669`.
- **Predicted power per gear at 90 rpm on the flat:** 81 W in gear 12, 163 W in gear 16 and 342 W in gear 20. The [manual check](../testing/manual-checks/trainer-control.md) measures them on a KICKR CORE.
- **The freewheel's parameters come from a scenario study.** A road bicycle is simulated against a fitted model of a KICKR CORE:
  - its flywheel, its brake, telemetry 0.4 s late, command latency 0.4 s;
  - calibrated to a real ride on the Amalfi coast, where the cadence report's jitter was measured at 3 %.

  The study scores both shifting modes and every parameter set by what a rider tolerates ([freewheel parameter study](../research/freewheel-parameter-study.md)). It also decided what *not* to ship: the freewheel is not offered with app-side shifting, because the study finds no gain there.
- **Pedalling on descents and catching up after an upshift** were studied the same way. Both stay experimental options, off by default ([descent pedalling study](../research/descent-pedalling-study.md), [ADR 0136](../decisions/0136-inertia-compensation-for-descents.md), [ADR 0137](../decisions/0137-catch-up-assist-after-an-upshift.md)).
- **Replay:** a ride with a climb, shifts and ERG replays identically, every command written to the trainer included (`tests/features/recording/trainer-control-replay.feature`).

## Try It

Without hardware, the end-to-end scenario rides with a simulated trainer and a simulated Zwift Ride (`tests/features/apps/ride-with-trainer-control.feature`). The simulated trainer has a control-point model: Feature bits, a power range, an answer per write, refusals while indications are off, and the Zwift handshake.

In the native app:
- move the focus to **Target power** in the HUD and press Enter for ERG;
- ↑ and ↓ change the target or the gear;
- press D for the debug HUD, which shows what ridrs tells the trainer.

With real hardware: [manual check](../testing/manual-checks/trainer-control.md).

## Further

- Architecture: [trainer control](../architecture/trainer-control.md), [physics](../architecture/physics.md).
- Decisions:
  - [ADR 0054](../decisions/0054-trainer-load-and-virtual-gear-formula.md): the trainer load;
  - [ADR 0055](../decisions/0055-virtual-gears-and-never-stale-series.md): virtual gears;
  - [ADR 0056](../decisions/0056-ftms-trainer-control.md): FTMS control;
  - [ADR 0089](../decisions/0089-a-device-made-of-several-parts.md): the Zwift Ride as one device;
  - [ADR 0128](../decisions/0128-choosing-the-drivetrain.md): drivetrains;
  - [ADR 0134](../decisions/0134-trainer-side-virtual-shifting-over-the-zwift-protocol.md): trainer-side shifting;
  - [ADR 0135](../decisions/0135-virtual-freewheel-and-its-parameters.md): the virtual freewheel.
- Code: `plugins/physics-trainer-load/`, `plugins/control-virtual-gears/`, `plugins/control-erg/`, `plugins/control-freewheel/`, `plugins/device-ftms-trainer/`.
