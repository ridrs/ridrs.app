<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Trainer Control

How it grew: [phase 8](../history.md#phase-8-trainer-control). What it gives riders: [the trainer follows the road](../features/trainer-control.md), [a garage with real drivetrains](../features/garage.md).

The virtual gradient and speed drive the trainer's resistance, the Zwift Ride shifts virtual gears, and in ERG the trainer holds a target power. **The physics computes what the trainer should feel; the device plugin decides how to tell its trainer.**

```text
                       physics (clock-driven, 10 ms)                       device side (in turns of inputs)
 metric.power ─► … ─► physics-virtual-speed ─► physics.state / state-batch ─┐
                                                 + trainerLoad              │ derived event
 controller.buttons-changed ─► control-virtual-gears                        ▼
 drivetrain.shift-requested ─►   │ series drivetrain.virtual-gear      device-ftms-trainer
                                 ▼ (hold, never stale)                  │ mode by target + Feature bits
                        physics-trainer-load (reader only)              │ clamps, rate-limits, encodes
                          resistance / resistanceWithVirtualGear        ▼
 UI widget ─► trainer.erg-requested ─► control-erg ─► trainer.target-power (input)
                                                       trainer.command, trainer.control-changed
                                                       device.raw-write ─► BLE write with response
                     trainer answers 80 <op> <result> ─► device.raw-notification (input)
```

## Two ways to shift the virtual gears (ADR 0134)

The rider chooses in the settings who applies the gear; the choice is the input `trainer.shifting-chosen` and also works during a ride.

| | App shifts (default) | Trainer shifts |
|---|---|---|
| Trainer protocol | FTMS Indoor Bike Simulation (0x11) | Zwift service `00000001-19ca-…`: "RideOn", then HubCommands (op code 0x04) |
| Load sent | `resistanceWithVirtualGear` (gradient with the gear transform) | `resistance` (the plain road), gear ratio, rider and bike mass |
| Virtual speed | integrated from the power, 91 kg | integrated from the power as well ([ADR 0149](../decisions/0149-the-ride-speed-always-from-the-physics.md)); the trainer's wheel speed (`measurement.trainer-speed` → `metric.trainer-speed`) is shown in the debug HUD only |
| Without the Zwift service, without an answer to "RideOn", or after 3 failed Zwift writes | | falls back to the left column; settings, device details and debug HUD say so |

```text
trainer shifts:  physics-trainer-load ──resistance + virtualGear.ratio + mass──► device-ftms-trainer ──► Zwift control point …0003
                 trainer wheel speed ◄── Zwift riding data …0002, only if plausible (cadence × ratio × circumference) ──┘
                 └─► measurement.trainer-speed ─► metric-trainer-speed ─► series ─► debug HUD (not the physics, ADR 0149)
```

## The virtual freewheel (ADR 0135)

An option next to the choice of who shifts, off by default; recommended, provisionally, with the trainer shifting itself, **not offered with ridrs shifting** (once the one scenario that decided mode 1 is scored fairly the study finds no gain there without the Amalfi windows; ADR 0135). The settings plugin hands it to the ride as the input `trainer.freewheel-chosen` as `chosen && shifting === 'trainer'`, so a stored "on" has no effect in mode 1; the settings offer the option only while the trainer's shifting is active (not merely chosen); `control-freewheel` writes it as the series `drivetrain.freewheel` (0 inactive, 2 on while the trainer's own shifting is active; 0 in ERG and in every fallback to ridrs shifting; the mode-1 value 1 is known to the physics but never written); `physics-virtual-speed` reads it. The app owns the virtual speed with it on or off (ADR 0149); with it on:

- pedal speed = cadence × virtual gear ratio × 2.105 m;
- **freewheel** while the pedals are slower than the bike by more than a relative margin (mode 1: engages within the larger of 3 m/s and 50 % of the virtual speed, lets go the larger of 1.5 m/s and 5 % further back; mode 2: engages from 50 %, lets go below 45 % of the virtual speed; no alignment in either; a cadence-report dropout is detected from telemetry and the old ratio is held 1.5 s after a gear change; inactive in mode 2 means the speed is integrated): the rider's power does not drive the bike (gravity, rolling and air resistance only) and `trainerLoad.freewheel` asks the device plugin for the lowest load;
- **engaged** once they are within the margin: the power counts again and the real load comes back over 3 s (no alignment of the speed to the pedals is chosen in either mode; the code still has it, off);
- **inactive** without a cadence, and for a cadence below 20 rpm with at least 30 W after a cadence of 40 rpm or more (a dropout of the report); switched off in a ride, the load ramps out and the speed goes on from where it was.

`device-ftms-trainer` blends the command by the load (`freewheel-command.ts`): mode 1 sends the gradient from −10 % (the clamp) to the geared one, mode 2 the incline from −10 % to the road's with the real gear ratio unchanged. A transition or a ramp step goes out at once (at most 4 per second), like a shift. The parameters are the result of the scenario study ([docs/research/freewheel-parameter-study.md](../research/freewheel-parameter-study.md)); the debug HUD shows state, pedals against ride and the command.

## Inertia compensation (ADR 0136)

An experimental option, off by default and offered only with the trainer shifting itself **and the virtual freewheel on**: `trainer.compensation-chosen` → ui-settings state `trainer.compensation` (handed over at host start, on change and with every ride); `device-ftms-trainer` adds a gradient to the Zwift simulation while the bike accelerates down a descent (`inertia-compensation.ts`): half of the missing flywheel inertia, 2 s filter, at most +10 %, never negative, weighted smoothly from −1 % to −3 %, counted only while the rider pedals engaged (not coasting, not freewheeling, not for 3 s after he resumes or after a gear change). Mode 1 and a ride without the freewheel get nothing. The study does not show that it helps (ADR 0136). With it off the payloads are unchanged; while on, `trainer.control-changed.compensation` carries `{ applies, active, acceleration, added }` for the debug HUD.

## Plugins

| Plugin | Type | Role |
|---|---|---|
| `physics-trainer-load` | physics | `physics.trainer-load`: both loads per step as FTMS simulation parameters ([ADR 0054](../decisions/0054-trainer-load-and-virtual-gear-formula.md)) |
| `control-virtual-gears` | control | 24 virtual gears from any controller's shift buttons and the rider's shifts in the activity screen (`drivetrain.shift-requested`, an input from the UI); series `drivetrain.virtual-gear`, event `drivetrain.gear-changed` ([ADR 0055](../decisions/0055-virtual-gears-and-never-stale-series.md)). With the bicycle frozen for the ride, its drivetrain instead, shifted with the groupset's own controls and modes (Shimano Di2, SRAM AXS with its paddle window, Campagnolo, one chainring, single-speed) and with multi-shift while a button is held, on `ctx.clock` tasks ([ADR 0060](../decisions/0060-equipment-garage-and-the-frozen-bicycle.md), [ADR 0128](../decisions/0128-choosing-the-drivetrain.md)) |
| `control-erg` | control, transport (a driver) | the rider's ERG target from the activity screen and the power-up buttons, as the input `trainer.target-power` |
| `device-ftms-trainer` | device | reads the Feature, takes control, chooses and sends the commands ([ADR 0056](../decisions/0056-ftms-trainer-control.md)) |
| `ui-widget-erg-dispatch` | ui | one place in the HUD (`hud/widget`, order 7): shows `hud/erg-off` (the gear) while ERG is off and `hud/erg-on` (the target) while it is on; knows neither widget |
| `ui-widget-virtual-gear` | ui | in `hud/erg-off`: "12 / 24", or with a bicycle's drivetrain the gear large and "50 × 17" below (ADR 0060); with one chainring the sprocket's position, on a single-speed the teeth alone (ADR 0128); ↑/↓ shift while focused, + and - anywhere on the screen without ERG |
| `ui-widget-target-power` | ui | the ERG toggle (`hud/widget`, order 8): "On" or "Off", Enter turns ERG on and off; and the target (`hud/erg-on`): "150 W", ↑/↓ ±5 W while focused, + and - anywhere on the screen, Back leaves ERG while focused |
| `control-freewheel` | control | the series `drivetrain.freewheel` from the input `trainer.freewheel-chosen` (ADR 0135) |
| `metric-trainer-speed` | metric | the trainer's wheel speed in m/s as a temporal series, fed only while the trainer shifts by itself (ADR 0134) |
| `ui-settings` | ui | the choice "Virtual gears: ridrs (FTMS) / Trainer (Zwift)", the state `trainer.shifting` and the line that says what really happens |
| `ui-debug-trainer` | ui | what ridrs tells the trainer (D toggles it); with the trainer's own shifting also the rows Shifting, Zwift and Speed |

`ui-devices` shows the trainer's control state in its details: "Control: simulation", "simulation, the trainer shifts", "ERG 150 W", "refused", "lost"; a trainer ridrs cannot control shows no control line.

## Rules

- The physics never knows a trainer, a mode or a capability; it computes both loads for the same step and never changes the motion. The virtual speed always comes from the measured power, ERG included; trainer commands never feed back (the one exception is the speed of a trainer that shifts by itself, ADR 0134: it enters as a measurement, not as a command).
- The gear source and the trainer load are optional (`optionalRequires`, [ADR 0053](../decisions/0053-optional-capabilities.md)): without a gear source the load with the gear equals the load without it; without a trainer load the engine rides as before.
- Only `device-ftms-trainer` writes to the trainer, through the peripheral link; dependency-cruiser enforces it.
- A command is a state, not a message ([ADR 0184](../decisions/0184-newest-trainer-command-wins-and-reconnect-on-a-stalled-write.md)): each write names its kind (the FTMS load, simulation or target power; the Zwift road; the Zwift gear and masses), and behind a write in flight only the newest of each kind waits. A write that hangs for 5 s reconnects the trainer; on the new connection the plugin sends its current state.
- Every decision is made in a turn, from inputs and derived events, on the logical clock: a replay without a trainer publishes the same commands.
- While an ERG target is in force or the workout is halted, `control-virtual-gears` ignores shift inputs so the hidden gear never changes behind the rider's back.
- While the rider cannot hold a workout step's power target, the workout player halts the workout and sets no target: `device-ftms-trainer` releases the trainer to a zero-brake simulation (`wind 0, grade 0, Crr 0, cw 0`), over the Zwift protocol as well when the trainer shifts by itself, until a countdown ramps the target back up from at most 100 W (and never above the step's target) ([ADR 0113](../decisions/0113-the-workout-halts-while-the-rider-cannot-hold-its-target.md)). In the ramp of a workout marked as an FTP ramp test, the player does not halt: it begins the step after the ramp at once, also after 5 s below 80 % of the target ([ADR 0173](../decisions/0173-a-workout-that-is-a-test.md)).

## Defaults

| Parameter | Default | Owner |
|---|---|---|
| Real chainring / cog | 34 T / 14 T | `control-virtual-gears` |
| Virtual gears | 24, geometric 1.0 … 4.818, start gear 12 at each new ride (a resume keeps the gear) | `control-virtual-gears` |
| Simulation command interval | ≥ 1000 ms, on change only | `device-ftms-trainer` |
| ERG target and gear changes | at once, ≤ 4 per second | `device-ftms-trainer` |
| ERG target step / default | 5 W / 150 W | `control-erg` |
| ERG target range | the trainer's Supported Power Range, else 0–2000 W | `device-ftms-trainer` |
| Gradient sent | −10 % … +20 % | `device-ftms-trainer` |
| "RideOn" timeout | 2 s for the 6-byte form, then 2 s for the 8-byte form, then FTMS | `device-ftms-trainer` |
| Zwift simulation / physical parameters | ≥ 1000 ms and on change / at once on a shift or mass change, ≤ 4 per second | `device-ftms-trainer` |
| Bicycle mass sent in the Zwift protocol | 10 kg, the rider's share is the rest of the simulated mass | `device-ftms-trainer` |

## Tests

- `tests/features/devices/ftms-trainer-control.feature`, `trainer-modes.feature`, `trainer-control-transports.feature`, `trainer-write-stall.feature` (newest command wins, reconnect on a stalled write);
- `tests/features/physics/trainer-load.feature`, `virtual-gears.feature`;
- `tests/features/recording/trainer-control-replay.feature`, `tests/features/ui/trainer-control-details.feature`;
- `tests/features/devices/zwift-trainer-shifting.feature` (handshake, fallback, live switch, speed), `tests/features/ui/trainer-shifting-setting.feature`, `tests/features/ui/trainer-debug-hud.feature`;
- `tests/features/physics/virtual-freewheel.feature`, `tests/features/devices/virtual-freewheel-trainer.feature` (the freewheel's physics, the commands in both modes, replay in `trainer-control-replay.feature`);
- `tests/research/freewheel/` (the reference simulation and the regression tests of the study);
- `tests/features/apps/ride-with-trainer-control.feature` (the e2e with the simulated trainer and Zwift Ride);
- Vitest: the Zwift wire format (`zwift.test.ts`, with the bytes of SHIFTR's sample), the handshake and the commands in `control.test.ts`; control-point encoding and decoding, the Feature parser, the rate limiter, the gear table and the load-with-gear invariant.

`BleSimulator.addFtmsTrainer(name, { zwift })` adds a `SimulatedZwiftTrainer`: it answers "RideOn" (`any`, only the 8-byte form, or never), decodes the HubCommands and sends riding data.

The `BleSimulator` FTMS trainer has a control-point model (`addFtmsTrainer(name, { control })`): Feature bits, a power range, an answer per write (success unless told otherwise), refusal while indications are off, and the ERG target as Indoor Bike Data power in the e2e fixture.
