<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0134: Trainer-Side Virtual Shifting over the Zwift Protocol, as a Second Mode

Status: implemented as an MVP on 2026-11-15, **not yet tested on hardware**. Follows [ADR 0057](0057-trainer-side-virtual-shifting-findings.md) (findings of the spike) and the physics investigation of the Amalfi ride of 2026-11-15 (`plans/trainer-resistance-investigation.md`). Amends [ADR 0054](0054-trainer-load-and-virtual-gear-formula.md) and [ADR 0056](0056-ftms-trainer-control.md) (the "not in this phase" output).

## Context

With app-side gears (ADR 0054) the app integrates 91 kg at the virtual speed, while the trainer's flywheel has a speed and an inertia of its own. The two motion states are coupled only by a static, gear-transformed gradient that bakes in the air drag at the virtual speed. At high gears and in descents the flywheel runs away from the virtual ride and the feel is wrong: the flywheel is faster than the virtual ride allows, the rider's power is measured at the brake, and the virtual speed does not follow. The remedy is that **the trainer is the wheel**: one motion state, the trainer's, with the gear applied by the trainer itself, as Zwift does on a Zwift Hub, KICKR CORE 2 or (from firmware 1.3.17) KICKR CORE.

## Decision

Two modes, chosen by the rider in the settings ("Virtual gears": "ridrs (FTMS)" or "Trainer (Zwift)"), changeable between rides and **during a ride without a reconnect**:

| | App shifts (default, unchanged) | Trainer shifts (new) |
|---|---|---|
| Gear | `control-virtual-gears` | the same: the Zwift Ride's buttons and the activity screen still choose the gear |
| Load | `physics-trainer-load`, `resistanceWithVirtualGear` over FTMS 0x11 | `resistance` (no gear transform) plus ratio and mass over the Zwift protocol |
| Virtual speed | integrated from the power (91 kg) | the trainer's wheel speed |

### The choice

- App state `trainer.shifting` and service `trainer.set-shifting`, owned by `ui-settings`, kept in the user settings document `config/user/ui-settings/trainer-shifting.json` ([ADR 0054](0054-plugin-settings-and-remembered-devices.md), [ADR 0052](0052-persistence-domains-and-plan.md); the same conventions as `app.language`). The state also mirrors the trainer's own report (`trainer.control-changed`), so the settings can say what really happens.
- The choice **enters the ride as an input** (rule 13): `trainer.shifting-chosen { mode }`, accepted by `ui-settings` when the host has started, whenever it changes, and with every ride start (`activity.state-changed` running), so that a recording holds it and a replay repeats it. `device-ftms-trainer` listens to it.

### Fallback, and showing it

The trainer's Zwift service is subscribed as an optional characteristic set on every connection (like the FTMS control point). The control reports `shifting { chosen, active, zwift }` in `trainer.control-changed` once the rider chose the trainer's shifting (with ridrs shifting the field is absent, so the events of mode 1 are as before):

- `zwift: not-offered`: the trainer shows no Zwift service. ridrs shifts itself over FTMS (mode 1).
- `zwift: no-answer`: the trainer showed the service but did not answer "RideOn" twice (6 bytes, then 8 bytes, 2 s each). ridrs shifts itself over FTMS. Choosing again retries.
- `zwift: idle | handshaking | ready`: asked or not; `active: trainer` only when `ready`.

The settings say it in a sentence ("This trainer does not offer Zwift shifting: ridrs shifts the gears over FTMS instead."), the device details show "simulation, the trainer shifts", and the debug HUD (`ui-debug-trainer`) shows the three states.

While the handshake runs, ridrs shifts with FTMS as in mode 1; when the trainer answers, the Zwift commands take over at once and the FTMS load stops. Back to mode 1 sends the gear ratio 0 (plain simulation, per SHIFTR) and the FTMS load at once.

### The Zwift protocol: what is sent

Service `00000001-19ca-4651-86e5-fa29dcdd09d1`, characteristics `…0002` (notify), `…0003` (control point, written **without response**: the KICKR CORE refused a write with response, "Writing is not permitted", on 2026-11-17) and `…0004` (answers), the same family as the Zwift Ride's.

1. Handshake: "RideOn" (`52 69 64 65 4f 6e`) to `…0003`; the trainer answers "RideOn" (with more bytes) on `…0004`. Without an answer after 2 s the 8-byte form `52 69 64 65 4f 6e 02 00` is tried. Nothing is written to the service while the rider has ridrs shift: the handshake starts with the choice.
2. Commands, op code `0x04` and then a protobuf `HubCommand`, in **separate writes** as Zwift sends them:
   - simulation, field 4: incline (field 2, sint32, % × 100, i.e. rise over run × 10000), CWa (field 3, uint32, kg/m × 10000), Crr (field 4, uint32, × 100000); wind (field 1, sint32, m/s × 100) only when not 0. This is the plain road: the gradient **without** the gear transform, Crr and CWa of the physics, at most once a second and when it changes (ADR 0056, D5).
   - physical parameters, field 5: gear ratio (field 2, uint32, × 10000; **0 means no virtual gear**), bike mass (field 4, × 100 kg), rider mass (field 5, × 100 kg). Sent at once on a shift, at most 4 per second, and after the handshake. The mass is the sum the physics simulates, read from `physics.state` (`PhysicsState.mass`; no field was added to the trainer load, so the events of mode 1 are unchanged); without a known mass the physical parameters are not sent. The bike's share is fixed at 10 kg, the rider's is the rest (the trainer is believed to use the sum).
3. The Zwift path does not depend on FTMS control: it has its own condition (Zwift active and riding). FTMS "Request Control" is still sent on every connection, because ERG and the fallback to mode 1 need it; if the trainer refuses or revokes it, the Zwift commands still go out. Writes to the Zwift control point that fail three times in a row (told apart from FTMS writes by their characteristic) set `zwift: no-answer`, report `trainer-command-failed` and put ridrs back in charge of the gears, visibly.
4. ERG stays FTMS (`0x05`); leaving ERG sends both Zwift commands again. At the end of a ride a flat road and ratio 0 are sent, after the FTMS neutral simulation of ADR 0056.

The gear ratio is the virtual ratio itself (chainring over cog of the virtual gear, 1.0 … 4.545 with 50/34 × 11–34), not relative: the trainer relates it to its real gear of 34/14 (2.4286), as Zwift's 0.75 … 5.49 table does.

**Gears beyond Zwift's ratios** (added on 2026-12-01, with the drivetrains of [ADR 0128](0128-choosing-the-drivetrain.md)). A bicycle can now have gears outside 0.75 … 5.49, such as 30 × 52 (0.58) of a SRAM Eagle. What a trainer does with such a ratio is not known, and limiting the value sent would let the gear shown and the load felt drift apart. So with any such gear in the drivetrain of the ride (`activity.equipment`, read when the ride starts) ridrs shifts over FTMS for the whole ride, and the status says `gears-out-of-range`. The whole drivetrain decides and not the current gear, so that no single shift changes who shifts. ridrs' own 24 gears, without a bicycle, are Zwift's.

### The motion state: where the virtual speed comes from

**Superseded by [ADR 0149](0149-the-ride-speed-always-from-the-physics.md) (2026-12-04):** the ride no longer follows the trainer's wheel; its speed always comes from the power and the road. The trainer's speed is still read and shown in the debug HUD.

The trainer's wheel is the one inertia, so in trainer mode the virtual speed **is** the trainer's wheel speed:

- `device-ftms-trainer` publishes `measurement.trainer-speed` (m/s) only while `active: trainer` **and** the speed of the Zwift riding data (op code `0x03`, field 3) is trusted. The FTMS Indoor Bike Data speed is **not** used: the KICKR's FTMS speed is a pure flywheel quantity (about 1.218 × cadence × 34/14 × 2.105 m / 60), not the virtual wheel with the gear.
- The unit of field 3 is not known. SHIFTR's emulated trainer sends 0 there; only virtual-cog names it "SpeedX100", without a unit, and its golden packet `0308be01105018bd06…` (190 W, 80 rpm, field 3 = 829) is implausible as km/h × 100 (8.3 km/h at 80 rpm) and plausible as m/s × 100 (29.8 km/h). So `zwift-shifting.ts` (`judgeSpeed`) decides per packet: the speed counts only if it is above 0 while the rider pedals and within a corridor (0.55 … 1.8) around cadence × gear ratio × 2.1 m / 60, reading the raw value as km/h × 100 or m/s × 100, whichever fits better. A value that fits neither, 0 while pedalling, or no cadence to check against (before a unit was trusted) is not trusted: the series goes unavailable at once (`lostBy` in `metric-source`) and the ride integrates the power as in mode 1. `ZWIFT_SHIFTING_DEFAULTS.speedUnit` (`auto`, `kmh`, `ms`) fixes the unit once the first real ride has shown it. `trainer.zwift-data` carries the raw value, the speed taken, the unit and a note; the debug HUD row "Speed source" shows "Zwift, read as …" or "integrated from power (reason)".
- The metric plugin `metric-trainer-speed` writes it to the temporal series `metric.trainer-speed` (strategy `damped-trend`). The series becomes unavailable as soon as the trainer stops shifting by itself or its speed is not trusted, instead of going stale after seconds.
- `physics-virtual-speed` reads it as an optional series. When it has a value, the step does not integrate: `followWheel` sets speed to the wheel speed and integrates the distance as a trapezoid (`integrator.ts`). On the switch to the wheel's speed the speed closes the gap in a ramp of 1 s (`WHEEL_RAMP_SECONDS`) instead of jumping. Otherwise it integrates as before. The ride's world and "the rider pedals" start rules are unchanged.
- Consequences: switching to app mode makes the series go stale after a few seconds, and the integrator takes over from the last speed; switching to trainer mode makes the speed jump to the wheel's. The physics never knows the mode; it only sees whether the series has a value.
- Rule 11 holds: the physics reads input data only through readers; the trainer's reports reach it through a metric plugin and the temporal layer. The derived events (`trainer.command`, `trainer.zwift-data`, `trainer.control-changed`) are compared in a replay without a trainer.

### Debug visibility for the first use

- `trainer.zwift-data` (derived): "RideOn" answer, riding data, every other packet by op code and bytes (up to 32), malformed ones with the reason. Also logged through `ctx.logger` with every Zwift command.
- Debug HUD rows "Shifting", "Zwift" (last ratio and mass sent, last riding data, last unknown packet) and "Speed" (ride against trainer), shown once the rider chose the trainer's shifting.

## Sources

All were read only; no code was copied. SHIFTR is GPL-3.0, so its text is not reproduced here; the wire facts are interoperability facts.

- **SHIFTR** (doudar, GPL-3.0), https://github.com/doudar/SHIFTR: `src/DirConManager.cpp` (`processZwiftSyncRequest`, `getZwiftDataValues`, `updateSIMModeResistance`, `zwiftSyncRideOnAnswer`), `include/UUIDs.h`, `VirtualShifting.md`. It emulates the trainer for the Zwift app, so it shows what **Zwift itself writes**: "RideOn" with 8 bytes, op code `0x04`; `04 22 <n> 10 <incline> 18 <CWa> 20 <Crr>` (sample `04 22 09 10 8D 01 18 EC 27 20 90 03`: incline -0.71 %, CWa 5100, Crr 400, the sign in bit 0 of the value = zigzag), `04 2A <n> 10 <ratio × 10000> 20 <bike × 100> 28 <rider × 100>` (a ratio of 0 means plain simulation), `04 18 <W>` for ERG; the ratios 0.75 … 5.49; the Zwift cog with 14 teeth and the chainring of 34.
- **virtual-cog** (pymmog, Unlicense), https://github.com/pymmog/virtual-cog: `VirtualCog/Devices/Shared/zwift.proto` (HubCommand, SimulationParam, PhysicalParam, HubRidingData with their units), `ZwiftProtobuf.swift`, `Devices/Kickr/KickrZwiftClient.swift` (a **client**: plain "RideOn" of 6 bytes, HubCommands written with response to `…0003`, riding data on `…0002`), `BleUUIDs.swift`. Targets the KICKR CORE 2 (firmware 2.2.44 and later); not yet validated on hardware by its author either (its README says so).
- **QDomyos-Zwift** (Roberto Viola), https://github.com/cagnulein/qdomyos-zwift: the original reverse engineering of the Zwift Direct Connect and "Hub" protocol that SHIFTR credits.
- **ajchellew/zwiftplay**, https://github.com/ajchellew/zwiftplay: the same service for the Zwift Play and Click controllers (notes on "RideOn", encryption of the controllers).
- **Wahoo support**, "Virtual shifting with Wahoo smart trainers": which trainers and firmware have it.
- Existing: [ADR 0040](0040-zwift-ride-protobuf-wire-bufbuild.md) (`@bufbuild/protobuf`, now also in `device-ftms-trainer` and the simulator) and [ADR 0057](0057-trainer-side-virtual-shifting-findings.md).

## What is confirmed, what is guessed

| Part | Status |
|---|---|
| UUIDs of the service and its three characteristics | confirmed by SHIFTR and virtual-cog |
| Op code `0x04` + HubCommand; SimulationParam fields 1–4 and PhysicalParam fields 2, 4, 5 with units | confirmed by both, in both directions (SHIFTR from Zwift's own bytes; reproduced byte for byte in `zwift.test.ts`) |
| Ratio 0 = plain simulation | SHIFTR (as the trainer's side); not verified on a trainer |
| Riding data: op code `0x03`, fields 1–4 | virtual-cog only |
| Speed field of the riding data and its unit | open: SHIFTR sends 0, virtual-cog names it "SpeedX100" without a unit; read by plausibility (km/h or m/s × 100) and distrusted otherwise |
| That it is the speed of the **virtual** wheel (gear applied), not of the real flywheel | guessed; the debug HUD shows it next to the ride speed so that the first ride tells |
| 6-byte "RideOn" is accepted by the KICKR CORE v1 | guessed from virtual-cog (CORE 2) and the Ride; the 8-byte form of Zwift is the fallback |
| The trainer shows `…0001` to a third-party app, and with firmware 1.3.17 on the CORE v1 | open (ADR 0057); the reason for the fallback |
| The trainer sums rider and bike mass; the 10 kg bike share is arbitrary | guessed |
| Zwift commands and the FTMS control can be used side by side (FTMS "Request Control" is still sent; the Zwift path works without it) | guessed |
| Leaving ERG by a Zwift simulation | guessed |
| Behaviour of the trainer's inertia and brake (the "feel") | not tested; the purpose of the mode |

## Consequences

- Events of mode 1 are as before: no field was added to the physics events; the device plugin takes the mass from `physics.state`.
- New: `metric-trainer-speed`, `trainer.shifting-chosen`, `trainer.zwift-data`, `measurement.trainer-speed`, `metric.trainer-speed`, state `trainer.shifting`, service `trainer.set-shifting`, trainer modes `zwift-simulation`, commands `zwift-ride-on`, `zwift-simulation`, `zwift-physical`.
- The simulated trainer (`BleSimulator.addFtmsTrainer(…, { zwift })`, `SimulatedZwiftTrainer`) answers "RideOn", decodes the commands and sends riding data, so the whole path runs without hardware. It models what the sources say; it is no evidence of the real trainer.
## Known limitations (open design questions)

- **Downhill and coasting while following the trainer wheel (review finding B3).** In trainer mode without the virtual freewheel the virtual speed is the wheel's, so how the ride behaves in a descent or when the rider stops pedalling depends on the trainer's own simulation of gravity and inertia, which was not measured. The study of [ADR 0135](0135-virtual-freewheel-and-its-parameters.md) shows the failure in numbers (mode 2 off: the virtual speed is up to 50 km/h off the road's while coasting) and answers it with the **virtual freewheel** option, which is offered only with the trainer shifting itself (hidden with ridrs shifting, ADR 0135): with it on, the app owns the virtual speed and `followWheel` is not used. Switching it off with a large gap to the trainer's wheel closes the gap at about 2 m/s² at most (`wheelRampSeconds`).
- **ERG in trainer mode (B6).** ERG stays FTMS target power; how it interacts with a trainer that holds a Zwift simulation and gear (and whether a Zwift simulation ends ERG) is a guess. Not decided.

- Not part of this decision: a software fallback for FTMS-only trainers (the inertia emulation of the investigation's option B), the app as the wheel (option C), the immediate measures (a corrected GPX, a gradient slew rate), a Zwift ERG mode, reading the trainer's gear ratio (query 520) and the trainer's own reports of the resistance.
