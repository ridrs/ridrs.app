<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0172: FTP Ramp Test and New-FTP Detection

Status: proposed on 2026-12-11, on the maintainer's request; decisions F1–F10 of the implementation brief accepted as recommended on 2026-12-11. Decisions 1, 2, 4 and 9 amended by [ADR 0173](0173-a-workout-that-is-a-test.md) (2026-12-12): the ramp in watts from the FTP, a marked test instead of a shape, the player ends the ramp, the HUD from 75 % of the FTP and the result over the ride.

## Context

The rider wants an FTP test in ridrs: a ramp test that shows, during its steps, the FTP the rider would have if they stopped now, as motivation, and a screen that celebrates a new FTP with the old and the new value. The same screen should come when any ride's best power over a window of 20 or 30 minutes gives a higher FTP. The window comes from intervals.icu where it says one, else from ridrs' settings.

What the trainer apps do (researched 2026-12-11): Zwift steps 1 min from 100 W by 20 W, TrainerRoad 1 min by about 6 % FTP after 5 min warm-up; both take 0.75 × the best 1-minute power. Rouvy and Garmin take 0.75 × the last full step. Kuipers et al. (1985) interpolate the maximal power from the time held in the failed step. TrainerRoad found that openers or a longer warm-up do not change the result in a meaningful way; every source agrees that the warm-up must be the same every time. The 20-minute test takes 0.95 × the mean. intervals.icu's public API has `ftp_est_min_secs` on the Ride sport settings: the shortest effort its eFTP model takes.

## Decision

1. **The built-in workout `ftp-ramp-test`** (`library-ridrs`, focus `test`, CC-BY-SA-4.0, written by ridrs): 5 min 45 → 60 % FTP, 3 min 60 %, two openers of 15 s at 110 % with 45 s at 50 %, 1 min at 50 %, then 26 steps of 1 min from 50 % rising by 6 % FTP, and a 10-minute cool-down (F1). *Amended by ADR 0173: the ramp rises by 20 W from a start taken from the FTP.*
2. **A ramp is found by its shape** (`rampOf` in `@ridrs/workout`): the longest run of at least five timed steps of one length between 30 s and 3 min, steady targets in watts rising by the same amount give or take 1 W. An imported ramp test is recognized without a tag (F3). *Replaced by ADR 0173: only a workout marked as a test has a ramp.*
3. **The estimate is Kuipers' MAP × 0.75**: the step before plus the increment × the share of the step held, scaled by the workout's intensity; before the first ramp step one increment below it counts (F2). It rises every second, so it is exactly "the FTP if you stopped now".
4. **The ramp ends** when the workout halts in a ramp step (ADR 0113), the rider skips a step of it, the ride is paused or finished, or after 5 s below 80 % of the step's target (outside ERG, F10). The time below the target does not count; the result stays. *Amended by ADR 0173: the workout player ends the ramp and goes on with the step after it.*
5. **An FTP from sustained power** of any ride: the best mean over whole seconds in a row with a power reading, × (window / 1 h)^0.0467, the curve through 0.95 at 20 min and 1.0 at 60 min (F5).
6. **The window** is ridrs' user setting, 20 or 30 minutes, 20 by default; the chosen athlete profile's `ftpEstimateSeconds` (intervals.icu's `ftp_est_min_secs`, a new read-only field of the profile) applies when it lies between 10 and 60 minutes (F6). The window is taken when the ride starts.
7. **App state, not the bus** (rule 13): `ftp-detection`, a new app-side plugin, derives `ride.ftp-test` (keyed by session; the ramp's state, estimate, MAP and step, the window, the sustained power, and the `candidate`) from the ride's events, as `ride-summary` does, and owns `ftp.detection` with the service `ftp.detection-set` (F4). Nothing of it is recorded; a replay computes nothing of it.
8. **A new FTP** is a result that beats the ride's FTP by at least 1 W after rounding, the better of the ramp and the sustained FTP; without an FTP every result counts (F7).
9. **The HUD tile** `ui-widget-ftp-estimate` (`hud/widget`) shows the estimate, the difference to the ride's FTP and the step from the ramp's first step on, and the result once it ended; nothing in a ride without a ramp. *Amended by ADR 0173: the estimate from 75 % of the ride's FTP on, the result over the ride.*
10. **The new-FTP screen** opens the debriefing at the finish, once per ride: old → new, gain in W and %, W/kg, how it was measured and a line that fits the gain. **Adopt** has the focus and writes the FTP through `athlete.profile.update` into the chosen profile (and so to intervals.icu); Keep and Back leave it (F8, F9).
11. **The profile editor** (Me) offers the window as two chips, applied at once like a setting, and says when the profile's source sets it.

## Consequences

- A ramp result depends on the steps being ridden at their targets; ERG holds them. Without ERG the 80 % rule ends the test.
- The ramp's end lags the rider by up to the halt's detection time; the time below the target before it is taken out, so the result does not.
- One more tile in the HUD's widget row, for ramp rides only.
- A replay shows no FTP test: it is app state, like the ride summary.
- The brief planned a replay scenario for the estimate; it is not applicable, since app state is not computed in a replay (rule 13).

## Open

- A history of FTP results, the zones' heart-rate thresholds from a test and other tests (8-minute, CP) are not part of this.
