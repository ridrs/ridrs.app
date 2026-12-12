<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0173: A Workout That Is a Test

Status: proposed on 2026-12-12; decisions T1–T5 accepted by the maintainer on 2026-12-12, the ramp in watts on 2026-12-11. Amends [ADR 0172](0172-ftp-ramp-test-and-new-ftp-detection.md) (decisions 1, 2, 4 and 9).

## Context

ADR 0172 built the FTP ramp test as an ordinary workout: 26 steps rising by 6 % FTP, found by their shape, and the workout halted and eased back into the step when the rider stopped, as every workout does (ADR 0113). The maintainer pointed out that a ramp test is not an ordinary workout:

- **The slope sets the result.** A steeper ramp reaches a higher maximal aerobic power (MAP). A ramp in % FTP rises more steeply once the FTP rose, so the next test measures with another protocol; a wrong FTP makes it too steep or too flat; without an FTP there is no ramp at all.
- **The start sets the length, and must suit the rider.** Zwift's fixed start at 100 W makes a rider with an FTP of 400 W ride ten minutes below the warm-up.
- **It ends at failure.** The test is over the moment the rider can no longer hold the step; waiting for them and easing back in is wrong.
- **It shows the FTP while it runs**, and the result large once it ended.

So a test is a workout and a script at once.

## Decision

1. **T1: The test is marked in the workout.** The ridrs workout format gets an optional field `test`, for now `{ "kind": "ftp-ramp", "rampFrom": "<step id>" }`: the ramp begins at that top-level step and runs on while timed steps of one length (30 s – 3 min) with steady targets in watts rise by the same amount, at least five. The steps stay an ordinary workout that every format exports; the mark is what ridrs does beyond them. A mark without such a ramp fails the validation (`test-ramp-missing`). A staircase without the mark is no test: it halts and eases back in as every workout does. The shape alone (ADR 0172, decision 2) no longer makes a ramp: an ordinary workout with a staircase would otherwise end at the rider's first weak moment.
2. **T2: The workout player ends the ramp.** In a ramp step, when the workout would halt (ADR 0113), or after 5 s below 80 % of the step's target at the workout's intensity (with or without ERG), the player does not halt but begins the first step after the ramp at once (`WorkoutRun.jump`). It does so on the bus, from the recorded power alone, so a replay ends the ramp at the same moment. A rider who still stands still in the cool-down then halts it as usual. `ftp-detection` sees the end in the step change, as it sees a skipped step.
3. **T3: The result fills the screen.** `ui-widget-ftp-estimate` contributes a second element to `activity/hud`: when the ramp ended, the FTP, large, with the FTP so far and the gain, over the ride, while the cool-down goes on beneath it. Continue has the focus; Enter, Back or Continue closes it, once per ride. The tile keeps the result. Adopting the FTP stays at the finish (ADR 0172, decision 10), so the cool-down stays calm and the screen is the same for a test and for sustained power.
4. **T4: The ramp is in watts, started from the FTP.** It rises by 20 W per minute for every rider and every test (Zwift's slope, for which 0.75 × MAP is the usual factor). It starts at half the FTP and no lower than 12 steps below the expected MAP (FTP / 0.75), rounded down to 10 W: 90 W for an FTP of 180 W, 120 W for 245 W, 290 W for 400 W, so the ramp lasts 7 to 12 minutes. `resolveWorkout` moves every ramp step by the same watts when it resolves the workout with an FTP; the stored watts, 100 W to 600 W, are the ramp without one and what an export writes. The warm-up and the openers stay in % FTP: they set how rested the rider starts, not the result. ZWO holds no watts, so the built-in test's source is intervals.icu's workout text (`sources/ftp-ramp-test.txt`), which the catalogue's converter reads beside ZWO and FIT; its meta file adds the name, the description and the mark.
5. **T5: The estimate is shown once it says something.** From the ramp's first step the tile shows the step and its target (`target` in `ride.ftp-test`); the FTP the rider would have if they stopped now replaces it once it reaches 75 % of the ride's FTP, or, without one, from the third step (`estimateShown` in `@ridrs/workout`). In the first steps that FTP is far below the rider's and says nothing.

## Consequences

- Ramp results of one rider compare across tests and FTPs. Results of ADR 0172's % FTP ramp (2026-12-11) do not compare with them.
- Imported ramp tests (a ZWO of another app) are ordinary workouts until the format they come from can mark them; ridrs' own test is marked.
- `test` is an additive field of format v1; readers that do not know it refuse the workout (`strict`), as for every new field.
- The player knows one test; another kind of test is a new `kind` with its own behaviour, decided when it comes.
- The result layer lies over the ride; the HUD beneath it still runs.

## Open

- Marking imported tests (for example by a ZWO tag or a choice in the editor).
- A history of test results.
