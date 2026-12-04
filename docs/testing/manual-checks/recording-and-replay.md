<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Recording, Replay and FIT Export

How the feature came about: [Phase 9 recording replay and fit export](../../history.md#phase-9-recording-replay-and-fit-export).

On the Mac (and Android, pulling the files with `adb`):

1. Ride about 10 minutes with a trainer (or the Phase 3b developer companion's simulated trainer) and a heart-rate sensor.
2. Finish; note the "Ride saved" panel.
3. Run `recording inspect` and `recording replay` on the file. Record whether the replay is identical and how long it took.
4. Upload the FIT file to at least one platform (Garmin Connect, Strava or intervals.icu) and compare power, heart rate, distance and duration with ridrs.

Record the file sizes (`.ridrs`, `.fit`) per 10 minutes, the replay duration, the platform that accepted the FIT file and any warnings.
