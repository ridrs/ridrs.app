<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: The FTP Ramp Test

The decision: [ADR 0172](../../decisions/0172-ftp-ramp-test-and-new-ftp-detection.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)) with a real smart trainer in ERG, rested:

- In the library, **FTP Ramp Test** shows a warm-up, two openers and a staircase; its targets follow your FTP.
- During the warm-up the HUD shows no FTP tile. From the first ramp step on it shows "FTP if you stop now", the difference to your FTP and "Step n/26"; the number rises every second, the difference turns green once it is above your FTP.
- Stop pedalling: the workout halts, the tile switches to "Ramp test result" and keeps its number through the cool-down.
- Finish the ride: with a result above your FTP, the debriefing opens on "New FTP" with old → new, the gain and W/kg; Adopt has the visible focus. Press Enter: the debriefing follows, and Profile shows the new FTP (and intervals.icu, when it is the profile's source).
- Ride a second time and press Back on the screen: the FTP stays.
- With intervals.icu as the profile's source, Profile → Edit profile → New FTP from a ride says which window intervals.icu sets, when it is between 10 and 60 minutes.

Record your FTP before, the step and the second you stopped, the result on the tile, the trainer's power in the last full minute, and what the screen showed. Without hardware, `tests/features/activity/ftp-ramp-test.feature`, `tests/features/activity/ftp-from-sustained-power.feature`, `tests/features/ui/ftp-ramp-test-hud.feature`, `tests/features/ui/new-ftp-screen.feature` and `tests/features/ui/ftp-window-in-me.feature` run the same parts.
