<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Saving a ride with a controller

Use a maintainer-started Mac app and disposable test rides. For upload checks use authorized test accounts. The [dialog scenarios](../../../tests/features/ui/debriefing-dialog.feature), [recording outcomes](../../../tests/features/ui/recording-outcome.feature), [Intervals.icu retry](../../../tests/features/ui/upload-targets.feature) and [Strava retry](../../../tests/features/training/upload-to-strava.feature) exercise these operations with simulated storage or services.

1. Ride briefly with a controller, capture two screenshots and finish. Press Save immediately with both destinations off. Reopen the ride locally and check the title, summary and pictures.
2. On a second ride, edit the name, exclude one screenshot and select both destinations. Make one test destination unreachable. Use arrows and Enter to save. Check the visible focus, the name of the failed destination, the successful one and the local recording. On a compact display verify that all messages and footer actions fit in English and German.
3. Restore the connection, press Back, verify focus on Try again and press Enter. Check the number of activities at each destination and compare the title and start time with the local ride. For a lost Strava processing reply, verify that retry checks the existing upload before sending another file.
4. Finish another disposable ride. Open Delete, check that No has focus and cancel with Back. Confirm deletion on the second attempt. Verify that neither the recording nor its FIT file appears after the next launch.

Record the build, macOS version, window size, language, controller, destinations, focus transitions, local files, number of remote activities and observed errors. Omit tokens and personal data.
