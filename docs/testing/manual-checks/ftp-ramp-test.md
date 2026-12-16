<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: The FTP Ramp Test

The decisions: [ADR 0172](../../decisions/0172-ftp-ramp-test-and-new-ftp-detection.md), [ADR 0173](../../decisions/0173-a-workout-that-is-a-test.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)) with a real smart trainer in ERG, rested:

- In the library, **FTP Ramp Test** shows a warm-up, two openers and a staircase; for your FTP the ramp starts at half of it (or no lower than 12 steps below FTP / 0.75), in 10 W, and rises by 20 W.
- During warm-up check that there is no FTP row or empty gap. From the first ramp step on, look just below the ride facts at the top centre, inside the progress ring. Check that the lower left stays clear of FTP information and that the centre shows "Ramp test", the step's target and "Step n/26"; once the estimate reaches 75 % of your FTP it shows "Live FTP", the difference to your FTP and the step; the number rises every second, the difference turns green once it is above your FTP.
- Stop pedalling, or fall below 80 % of the target for 5 s: the cool-down begins at once (no countdown back into the step), and "Your FTP" fills the screen with your FTP so far and the gain; Continue has the visible focus. Enter or Back closes it; the top centre shows "Ramp test result" through the cool-down.
- Finish the ride: with a result above your FTP, the debriefing opens on "New FTP" with old → new, the gain and W/kg; Adopt has the visible focus. Press Enter: the debriefing follows, and Profile shows the new FTP (and intervals.icu, when it is the profile's source).
- Ride a second time and press Back on the screen: the FTP stays.
- With intervals.icu as the profile's source, Profile → Edit profile → New FTP from a ride says which window intervals.icu sets, when it is between 10 and 60 minutes.

Record your FTP before, the step and the second you stopped, when the cool-down began, the result on the screen and in the top centre, the trainer's power in the last full minute, and what the screen showed. Without hardware, `tests/features/activity/ftp-ramp-test.feature`, `tests/features/activity/ftp-from-sustained-power.feature`, `tests/features/ui/ftp-ramp-test-hud.feature`, `tests/features/ui/new-ftp-screen.feature` and `tests/features/ui/ftp-window-in-me.feature` run the same parts.
