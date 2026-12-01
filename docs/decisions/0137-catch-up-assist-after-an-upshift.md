<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0137: A Catch-Up Assist after an Upshift (an Experimental Option, Off by Default, Trainer Shifting Only)

Status: implemented on 2026-11-22 at the maintainer's request ("das bitte als weitere Option in den Einstellungen implementieren"), **not yet ridden**. Builds on [ADR 0134](0134-trainer-side-virtual-shifting-over-the-zwift-protocol.md) (the trainer shifts itself) and on the hardware findings of [ADR 0135](0135-virtual-freewheel-and-its-parameters.md) and [ADR 0136](0136-inertia-compensation-for-descents.md).

## Context

The ride of 2026-11-22 (`ride-20261122T093219Z-4bf983d2`, KICKR CORE, mode 2, freewheel and compensation off): "When I shift the big chainring to easy at high speed the resistance gets very low, which is fine. But when I shift back to hard it takes too long until it gets hard."

What the recording shows:

- **The app is not late.** A gear reaches the trainer 29 ms after the press (p90 50 ms, max 244 ms), and the incline sent is the road's.
- **The trainer has a freehub of its own.** Its speed is a simulated bike (ADR 0135). While the pedals (cadence × gear ratio × 2.105 m) are slower than that bike, it gives only a floor of about 80–90 W at 95 rpm; the load comes back once they have caught up. In the easy gear the bike rolls on, on a descent faster, so after the shift back the pedals are a few per cent short.
- **The bike closes the gap, not the legs.** In 7 upshifts at speed with the pedals behind, they caught up after a median of 8.5 s (p90 14 s); the cadence rose by 1–6 rpm while the bike lost 1–2 km/h. On the road the legs spin up in a fraction of a second; on the trainer they push the floor and the real flywheel and stay at their cadence.

The data are 1 Hz and the KICKR reports the cadence 1–2 s late; the picture is coarse but consistent.

## Decision

An option **"Catch-up assist"** ("Einkuppelhilfe"), off by default, in the trainer section of the settings next to the virtual freewheel and the inertia compensation, offered as soon as the trainer's own shifting is chosen (also before a trainer is connected).

- **What it does.** After an upshift, while the pedals are behind the bike, the incline sent to the trainer gets an addition, so that the trainer's simulated bike slows sooner and the pedals catch it sooner. While the pedals are behind the trainer freewheels, so the addition brakes the bike, not the legs.
- **In proportion to the gap, fading out.** The addition is `gain × gap`, where the gap is `1 − pedal speed / bike speed`, at most `maximum`. As the pedals close in it falls towards 0, so the moment the trainer engages again (which ridrs sees up to 2 s late) carries little extra load: at 50 km/h 1 % of incline is about 125 W at the legs.
- **When it starts:** with an increase of the virtual gear ratio, with the trainer shifting itself (Zwift mode active), the virtual freewheel off (with it on the app owns the speed and sends its own load), the rider pedalling (cadence and power above a floor) and the pedals behind by more than `engagedWithin`.
- **When it ends:** the pedals within `engagedWithin` of the bike, the rider stops pedalling (a coast is never braked), a downshift, `maximumSeconds` after the upshift, a new ride, or the option switched off. Another upshift while it runs starts it again.
- **Parameters** (`CATCH_UP_DEFAULTS`): `gain` 0.5, `maximum` 4 %, `engagedWithin` 3 %, `maximumSeconds` 6, `minimumCadence` 40 rpm, `minimumPower` 30 W, the wheel circumference 2.105 m. A gap of 8 % gives 4 %, about 0.4 m/s² more deceleration; 6 s bound the speed it can take to about 2.4 m/s in the worst case. They are a first guess to be checked on the trainer, not the result of a study.
- **Inputs, determinism.** The cadence and the power are the trainer's own indoor bike data, the bike's speed and the gear are the physics' (`physics.state-batch`), the time is `ctx.clock`. The choice is an input of the ride (`trainer.catch-up-chosen`), handed over at host start, on every change and at the start of every ride, like the other trainer choices (AGENTS.md rule 13). State `trainer.catch-up`, service `trainer.set-catch-up`, file `config/user/ui-settings/trainer-catch-up.json`.
- **Off is what it was.** With the option off no command changes.

## Consequences

- The virtual bike gets slower after an upshift than on the road, by what the addition takes. It is a deliberate departure from the road, accepted to get the load back sooner, and the reason the option is off by default and called experimental.
- With the overshoot of the late cadence report the rider may feel a short extra load when the pedals engage. If that is noticeable, `gain` or `maximum` come down, or the end moves to the trainer's power (a jump above the floor) instead of the cadence.
- Not part of this decision: a debug HUD row for the assist (the recording holds every command), a mode-1 variant (ridrs shifting has no trainer freehub), any change of the gear or the masses sent.

## What the first ride with it must show

On a descent at about 50 km/h: the big chainring to the small one, 3 s, back to the big one, once at the same cadence and once spinning up on purpose, with the option off and on. Compared: the seconds until the trainer's power is back, the speed lost, and whether the engagement feels like a kick.
