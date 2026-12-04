<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0147: The Ride Menu as a Live Dashboard over a Ride That Goes On

Status: accepted on 2026-12-04 by the maintainer. Amends [ADR 0108](0108-activity-menu-over-the-ride.md).

## Context

Under ADR 0108, **Menu** on the activity screen paused a running ride and **Continue ride** resumed it. Riders open the menu to check how the ride is going, change the workout or the route, or fix a device: none of that is a reason to stop the ride, the recording, the workout or the trainer. The menu also showed little of the ride: a workout name, a route name, two buttons per section.

## Decisions

- **No pause.** Opening **Menu** publishes nothing: the ride, its recording, the workout player and ERG go on while the ride menu, the choice of a workout or route, the devices or the settings are open. **Back to ride** (focused when the menu opens), **Close** and **Back** close the dialog; a ride the rider paused with **Pause** stays paused. The menu offers no pause of its own. `ui-activity-screen` no longer pauses for the menu nor resumes after it.
- **A live dashboard.** `ui-debriefing` shows, while the ride is not ended:
  - a header in the form of the garage's (ADR 0126): a glyph, **Ride menu**, "Your ride is running …" beneath it, the short accent under it and at the dialog's edge, no logo, and Close; then a strip with the ride time, distance, current power, current heart rate and elevation gained;
  - on the left (about 28 %): the **workout** and the **route** as one card each, with the current choice, a short detail and its profile (`ui.workout-chart` `micro`, `ui.route-profile` `card`, ADR 0083), that opens the choice in place of the dashboard (no separate Change buttons); **Devices** and **Settings** rows; set apart below a hairline at the foot, one above the other, **Back to ride** (lime) and **Finish ride** in a quiet danger style, which leads to Ride finished as before. Back to ride is one Up from Settings and one Up from Finish ride, so the keys and the controller reach it from anywhere in the column;
  - on the right: **Power distribution** and **Heart rate distribution**: a histogram of the time at each value (bins of 5 W and 2 bpm, wider where the axis would hold more than one bin per 5 px; off-white bars with slightly rounded tops) over muted bands of the athlete's zones (any number of them, each as wide as its range on a linear axis, Z1 … Zn at the top, in the zone colours of the in-ride gauges), the average marked as a faint dashed line, and the maximum and the average as two quiet figures under the heading; hovering a bar shows its range, zone, time and share of the time with a reading. The axis covers every zone bound and every reading, power from 0 W, heart rate from a round number below the first zone; the **Ride performance** chart (power, heart rate and the target power that was set at the time, dashed, with gaps where there was no reading or no target) and the **Ride stats** (average power, NP, IF, TSS, energy, average cadence; a dash for a number that cannot be known).
- **The ride summary is app state, not the bus (AGENTS.md rule 13).** A new plugin `ride-summary` (type `recording`, AGPL) follows the ride's events (`activity.state-changed`, `activity.athlete`, `metric.power`, `metric.heart-rate`, `metric.cadence`, `trainer.target-power`, `physics.state`) and owns the topic `ride.summary`, keyed by session, written once a second while the ride runs and kept for the latest session only. It holds the ride time (pauses left out), the odometer and the climb, the seconds at each whole watt and bpm with a reading, the stats, and the chart as at most 360 buckets (5 s wide, doubling as the ride gets long). The menu bins the seconds and lays the athlete's zones under them itself, so zones edited during the ride apply at once. Nothing of it is recorded or replayed, and no simulation plugin reads it.
  - A lost sensor is no reading: it counts in no zone, no average and no chart bucket (a gap). 0 W is a reading.
  - NP uses `normalizedPower` of `@ridrs/workout` over the seconds with a reading; IF = NP / the ride's FTP; TSS = h × IF² × 100 over the time with power; energy in kcal = the work in kJ / (4.184 × 0.24); the average cadence counts the time pedalled.
  - The target power is the one set at each time (`trainer.target-power`): a later workout change does not rewrite it.
- **Focus (AGENTS.md rule 12).** The workout and route cards are one focusable control each; returning from their choice focuses the card, returning from the devices or the settings focuses their row; live numbers never move the focus. Back leaves a choice first, then the menu. Finish ride is never focused by default.
- **The devices over the ride stay open.** `ui-devices` led into the ride whenever it saw a running ride (meant for a ride started in a second window); over the ride it now stays until the rider goes back.
- **One frame.** The dialog over the ride is up to 1400 × 880 px for the menu and the screens it opens, so it keeps its size between them.

## Consequences

- The recording of a ride no longer has a pause wherever the rider looked at the menu; a replay still reproduces every workout and route change made from it (ADR 0108).
- The stats while riding come from the live readings (`ride-summary`), the stats of the saved ride from its FIT file; they can differ by rounding and by the sampling of the readings.
- A ride continued after an interruption (ADR 0057) starts its summary from the continuation.
