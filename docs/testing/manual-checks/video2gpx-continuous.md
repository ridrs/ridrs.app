<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Review a continuous Video2GPX export

Use a copy of a completed project with its video and local height sources. In developer mode select the Python pipeline of this checkout. Load or recompute the height profile and open Export.

1. Choose “Straße und Film prüfen”. For the Amalfi 4K run, compare the still before the cut at 29:29 with the bend after it. Check the decreasing elevation and continuous north-up road. The transition at the camera stop immediately before it must consume zero metres.
2. Switch between original playback and the distance preview. At 20 km/h about 128 m take about 23 seconds. Check a separate stop where no road is missing. Mark each reviewed transition.
3. Attach a matching Scenic job to an unlinked project and verify its original settings and route are retained. Try an unrelated ID first. Check the original Scenic list and review all transitions on the linked project. Change the trim and verify the save action is disabled until the new selection is reviewed.
4. Save the ZIP. Inspect its digest list, the road GPX and the movie anchors, including the first time after the cut. Keep media and test data outside Git. Record project, revision, cut times, road length, grade and player behavior.

The [Cucumber scenarios](../../../tests/features/world/video2gpx-continuous.feature) exercise the desktop clock and job guard. The [pipeline tests](../../../apps/video2gpx/research/route-shape-matching/tests/test_continuous.py) cover geometry and transitions.

## Scenic through FIT

1. Use a test publication in Scenic. Upload the ZIP via the Video2GPX result action. Check the original movie time and road on the detail page. Compare the catalog revision with the uploaded SHA-256. Try a broken archive and undo a replacement on a test instance.
2. Download in ridrs through Scenic. Keep the downloaded movie, restart offline and check the same revision, road length, ascent and coverage. Verify that a failed refresh retains the last complete pair.
3. Begin before the gap. At Maiori the ordinary setting offers no skip. Check the centred countdown over the 3D road or GPX fallback. At 14,432 m it should read “Video resumes in 33 m”. Pause and check that only the pause message remains. Resume and check that the countdown disappears on the first movie frame. Record the distance and movie time. Compare with a ride using the same inputs without the film.
4. On a road with a 600 m gap, check keyboard, controller and pointer. For a short pilot use a test-only threshold. Check that Skip gap appears at the lower left once the next video is ready, leaving focus in place. Open it and verify that Keep riding is selected. Cancel and check focus returns to Skip gap. Pause with the warning open and verify that resuming requires a new confirmation. Test missing media. Confirm on a separate ride and check the recorded odometer at landing and the new gradient. See the [gap HUD scenarios](../../../tests/features/ui/video-gap-hud.feature).
5. Continue interrupted rides before, inside and after the gap. Finish offline. Compare the summary and the exported FIT with the recording, and the CLI output with the automatic file. Read both with the Garmin SDK. Check that only a confirmed jump suppresses all position and altitude values. Record the timer events, session and lap distances, sensor readings and switch latency. See the [ride scenarios](../../../tests/features/export/continuous.feature).
