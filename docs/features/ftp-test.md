<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# An FTP Test That Shows Its Result While You Ride

## What Riders Get

- A built-in **FTP ramp test**: ten minutes of warm-up with two short openers, then the target rises by 6 % FTP every minute until the rider can no longer hold it.
- From the ramp's first step on, a HUD tile shows **the FTP the rider would have if they stopped now**, rising every second, with the difference to their current FTP in green once it is higher. Once the rider stops, the tile shows the result.
- Every ride, with or without a workout, checks the rider's **best 20 minutes** (or 30, as the rider chooses, or as intervals.icu sets it).
- When a ride finds a higher FTP, the debriefing opens on a screen that celebrates it: old → new, the gain, W/kg and how it was measured. One Enter adopts it into the athlete profile and intervals.icu.

## Why It Is Hard

- A ramp test's result is usually computed once, after the fact, from the best minute of power. That number cannot be shown live: it jumps and lags.
- The rider stops by failing: the moment of failure has to be found from the trainer's halt or the power, and the seconds spent failing must not count.
- A 30-minute window needs another factor than the 20-minute test's 0.95, and intervals.icu's own window means something slightly different.
- The result must not rewrite the zones by itself: a spike of a power meter would.

## How ridrs Solves It

- **Kuipers' interpolation** (1985): the step before plus the increment × the share of the current step held. It rises with time alone, so it is the live value and the result alike; × 0.75 gives the FTP, as Zwift, TrainerRoad, Rouvy and Garmin take it.
- **A ramp is a shape**, not a tag: at least five equal steps rising by the same amount, so an imported ramp test works too.
- The ramp ends with the workout's halt (ADR 0113), a skipped step, a pause or the finish, or 5 s below 80 % of the target; the time below the target is taken out.
- **Sustained power** is the best mean over whole seconds in a row with a reading, × (window / 1 h)^0.0467: 0.95 at 20 min, 0.968 at 30 min, 1.0 at an hour. intervals.icu's `ftp_est_min_secs` applies only between 10 and 60 minutes: below, it is the shortest effort of its model, not an FTP test.
- Everything is **app state** derived from the ride's events (`ride.ftp-test`), never recorded; the screen asks before it changes the profile.

## Measured

- Zwift's ramp (100 W + 20 W/min), 30 s into the 12th step: MAP 310 W, FTP 233 W (`packages/workout/src/ftp/ftp.test.ts`).
- The built-in test for an FTP of 245 W: openers at 270 W, the ramp from 123 W to 490 W in 26 steps (`ftp-ramp-test.feature`).
- 20 minutes at 276 W give 262 W, 30 minutes at 270 W give 261 W (`ftp-from-sustained-power.feature`).

## Try It

Choose **FTP Ramp Test** in the library, ride it in ERG and stop when you cannot hold the target; finish the ride. Choose the window in Profile → Edit profile → New FTP from a ride. The manual check: [The FTP Ramp Test](../testing/manual-checks/ftp-ramp-test.md).

## Further

- [ADR 0172](../decisions/0172-ftp-ramp-test-and-new-ftp-detection.md): the decisions and their reasons.
- [Structured workouts](structured-workouts.md): the workout format and the halt.
- [intervals.icu and Strava](training-platforms.md): where the profile comes from and where Adopt writes to.
