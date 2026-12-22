<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Package downloads after a reload on Mac

Use a large Scenic route offered as a package in the [native development app](../../guide/getting-started.md#the-native-app). Keep the native process running during the first two checks.

1. Start a download. While the byte count is increasing, reload the webview. Check that the same route has one running job and progress continues. Cancel it on the new page. Check that writing stops and the route can be downloaded again.
2. Start again. Reload while bytes are still arriving and let the job finish. Check that one route becomes available and that its video plays.
3. Start another package and quit the app mid-transfer. Restart the app and request the same package again. With a stable ETag and range support, check that the partial file is reused.

Record the app revision, macOS version, route, byte counts before and after reload, the number of HTTP requests to the package URL and the final job status. A reload alone should produce no new package request. Avoid recording signed URLs. The [headless scenarios](../../../tests/features/world/background-jobs.feature) cover the page changes with simulated transfers.

## Pause, relocation and shutdown

1. Pause and resume a fresh download on the same page. Check the selected quality. A transfer reattached after a reload offers cancellation and completion only.
2. Play a streamed route, seek outside the buffered range and save an offline copy. Start moving the media folder with the stream open. Close playback after the save. Check that the route switches folders after the final user releases it. Restart and play it offline.
3. Start a refinement and reload while it runs. Check that the same stretch has one writer. Repeat with an external downloader. Quit during work with a Godot view open. Check in Activity Monitor that the observed helper, encoder and Godot process IDs are gone.

Record the job states, selected quality, route location before and after the move, playback result after restart, process IDs and any remaining children. Use a disposable media folder. The [relocation tests](../../../crates/ridrs-media/src/place/tests.rs) reproduce interruptions during a move.
