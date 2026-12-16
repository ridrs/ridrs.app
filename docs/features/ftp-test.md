<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# An FTP Test That Shows Its Result While You Ride

## What Riders Get

- A built-in **FTP ramp test**: ten minutes of warm-up with two short openers, then the target rises by 20 W every minute, from a start that suits the rider's FTP, until they can no longer hold it. The slope is the same for every rider and every test, so two tests compare.
- Just below the ride facts at the top centre, the HUD shows the step and its target, then **Live FTP**. This estimate updates every second and shows the result the rider would get by stopping now. The difference turns green when the estimate exceeds their current FTP.
- The moment the rider can no longer hold the step, the test is over: the cool-down begins at once and **the FTP fills the screen**, with the FTP so far and the gain. Close the result to see it below the ride facts during cool-down.
- Every ride, with or without a workout, checks the rider's **best 20 minutes** (or 30, as the rider chooses, or as intervals.icu sets it).
- When a ride finds a higher FTP, the debriefing opens on a screen that celebrates it: old → new, the gain, W/kg and how it was measured. One Enter adopts it into the athlete profile and intervals.icu.

## Why It Is Hard

- A ramp test's result is usually computed once, after the fact, from the best minute of power. That number cannot be shown live: it jumps and lags.
- The rider stops by failing: the moment of failure has to be found from the trainer's halt or the power, the seconds spent failing must not count, and an ordinary workout would wait for the rider and ease back in.
- A fixed start does not suit everyone: at 100 W, a rider with an FTP of 400 W rides ten minutes below the warm-up.
- A ramp's result depends on how steep it rises. A ramp in % FTP rises more steeply once the FTP rose, so the next test measures with another protocol.
- A 30-minute window needs another factor than the 20-minute test's 0.95, and intervals.icu's own window means something slightly different.
- The result must not rewrite the zones by itself: a spike of a power meter would.

## How ridrs Solves It

- **Kuipers' interpolation** (1985): the step before plus the increment × the share of the current step held. It rises with time alone, so it is the live value and the result alike; × 0.75 gives the FTP, as Zwift, TrainerRoad, Rouvy and Garmin take it.
- **A workout and a script**: the workout is marked as a test (`test` in the format, ADR 0173). Its steps stay an ordinary workout that every format exports; the mark tells ridrs where the ramp begins and how to ride it. The built-in test is a [workout template](../formats/ridrs-workout-template-v2.md) like the other built-in workouts: its ramp is one `ramp` block and the mark a `script` on it ([ADR 0174](../decisions/0174-workout-templates-with-a-chosen-duration.md)); it has one length, so it offers no duration.
- **The ramp is in watts, started from the FTP**: 20 W per minute for everyone; it starts at half the FTP and no lower than 12 steps below the expected maximal power, so it lasts 7 to 12 minutes. The warm-up and the openers follow the FTP.
- **The workout player ends the ramp** when the workout would halt (ADR 0113) or after 5 s below 80 % of the target, and goes on with the cool-down at once: on the bus, so a replay ends it at the same second. The time below the target is taken out of the result.
- The HUD shows the estimate from 75 % of the rider's FTP on: in the first steps it would show a number far below theirs.
- **Sustained power** is the best mean over whole seconds in a row with a reading, × (window / 1 h)^0.0467: 0.95 at 20 min, 0.968 at 30 min, 1.0 at an hour. intervals.icu's `ftp_est_min_secs` applies only between 10 and 60 minutes: below, it is the shortest effort of its model, not an FTP test.
- Everything is **app state** derived from the ride's events (`ride.ftp-test`), never recorded; switching into the ramp test after an easy pre-ride (or into another workout to cool down after the ramp ended) works in the same session, and the screen asks before it changes the profile.

## Measured

- Zwift's ramp (100 W + 20 W/min), 30 s into the 12th step: MAP 310 W, FTP 233 W (`packages/workout/src/ftp/ftp.test.ts`).
- The built-in test: for an FTP of 180 W the ramp runs from 90 W, for 245 W from 120 W, for 400 W from 290 W, always 20 W per minute (`ftp-ramp-test.feature`).
- 20 minutes at 276 W give 262 W, 30 minutes at 270 W give 261 W (`ftp-from-sustained-power.feature`).

## Try It

Choose **FTP Ramp Test** in the library, ride it in ERG and stop when you cannot hold the target; finish the ride. Choose the window in Profile → Edit profile → New FTP from a ride. The manual check: [The FTP Ramp Test](../testing/manual-checks/ftp-ramp-test.md).

## Further

- [ADR 0172](../decisions/0172-ftp-ramp-test-and-new-ftp-detection.md) and [ADR 0173](../decisions/0173-a-workout-that-is-a-test.md): the decisions and their reasons.
- [Structured workouts](structured-workouts.md): the workout format and the halt.
- [intervals.icu and Strava](training-platforms.md): where the profile comes from and where Adopt writes to.
