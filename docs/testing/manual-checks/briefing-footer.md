<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Briefing footer

Use a desktop window and a narrow display. Record the viewport size and screenshots for each check. The automated scenarios in [briefing.feature](../../../tests/features/ui/briefing.feature) cover the actions and labels.

1. Choose a route and workout. Check for 16 px between the list or summary and the footer when scrolled to the bottom.
2. With the trainer off, use arrows and Enter to choose **Connect**. Connect the trainer, then press Back. Check that the choices remain and only Back and Start Ride appear in the footer, regardless of the heart rate sensor.
3. Choose a route available for download in several qualities. Check that the download and quality buttons work inside the route panel without opening the route picker.
4. From route details, Next Ride and workout details, open the briefing with the controller. Check the fixed choice and return with Back. On a test host that refuses the first selection, check that the error is visible in both languages and the original action retains focus. Retry with Enter and record the selected route and workout.
