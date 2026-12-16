<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Settings on Wide and Compact Displays

Use English and German at desktop and phone widths. Record the viewport, language, platform and screenshots of any clipped controls.

1. Open Settings. Switch between General, Data & connections and Controller and check that the frame stays still. Check the focus ring on selected and unselected controls.
2. In General, choose Trainer (Zwift). Check that each explanation stays with its control and that long lines wrap. Restore the original mode.
3. Scroll Data & connections sideways with multiple services. Check that the row names remain visible and keyboard focus reaches each service.
4. Check the Controller rows at phone width. Open Licenses & credits from About at the bottom, then go back.

The [settings scenarios](../../../tests/features/ui/settings-layout.feature) cover grouping, the fixed frame and the data matrix without a display.

## Selection and feedback

Check that the active menu item is distinct from keyboard focus. Open Advanced and check the alignment of the choices. Start assigning a controller button, then cancel and verify that the waiting indication clears. On a host with Plugins, check a pending change and restore it. Open a component license and verify that long lines wrap.

## Ride HUD

1. Open Settings from the main screen and again from the ride menu. For each, compare the bounds of the centred frame before opening HUD, in the HUD overview, while editing and on return. They must match. Check that the same settings menu stays available and only the right pane contains HUD controls. Check the close button before and after scrolling. Compare the workout, centre panel, route, FTP estimate and gauges with their ride positions in fullscreen and with a title bar. Click each panel or dial and check the outline and editor. Add two metrics and swap time and speed. Resize to 1280 × 720 and check that the ring follows the panel as the readings wrap. On a phone, check that the preview clears the editor and that scrolling reaches all controls. Set cadence to 65–115 rpm and check both end labels. Clear the second and then the first metric. Check that the other three stay in their exact positions. Clear every remaining metric. Check that the metric row disappears with no gap above the FTP estimate and workout cue. Check that the progress ring fits the shorter panel and that a flat free ride shows no empty panel. Refill one position, restart and verify its location in a ride. Choose Done and check that the HUD tab has focus. Select General and check that the sample disappears. Record the viewport and any overlap.
2. With an FTP set, try a power range that includes it and one that excludes it. In a workout, show both the red FTP arrow and the orange target. Check that the values stay readable at riding distance.
3. From the ride menu change repeat depth during a nested workout. Check both clocks, the highlighted step, the progress ring and the countdown. Record the step and round numbers before and after each change.
4. Set an LTHR and enable its marker. Move the heart rate upper limit below LTHR and check the red marker disappears. Disable the heart rate average marker and check that the power triangle and both numbers remain. Reverse the two switches and check the preview and ride again.
5. On a route, compare the distance ridden and remaining with the total. Hide the distance and verify the profile still shows the rider.
6. Restart and check the saved choices. Reset only the HUD and verify the language is unchanged.
