<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Settings on Wide and Compact Displays

Use English and German at desktop and phone widths. Record the viewport, language, platform and screenshots of any clipped controls.

1. Open Settings. Switch tabs and check that the frame stays still. Check the focus ring on selected and unselected controls.
2. In General, choose Trainer (Zwift). Check that each explanation stays with its control and that long lines wrap. Restore the original mode.
3. Scroll Data & connections sideways with multiple services. Check that the row names remain visible and keyboard focus reaches each service.
4. Check the Controller rows at phone width. Open Licenses & credits from About at the bottom, then go back.

The [settings scenarios](../../../tests/features/ui/settings-layout.feature) cover grouping, the fixed frame and the data matrix without a display.

## Selection and feedback

Check that the active menu item is distinct from keyboard focus. Open Advanced and check the alignment of the choices. Start assigning a controller button, then cancel and verify that the waiting indication clears. On a host with Plugins, check a pending change and restore it. Open a component license and verify that long lines wrap.

## Ride HUD

1. Open HUD. Swap time and speed, set cadence to 65–115 rpm and check the preview at both widths. Verify both end labels and the three selectors remain readable.
2. With an FTP set, try a power range that includes it and one that excludes it. In a workout, show both the red FTP arrow and the orange target. Check that the values stay readable at riding distance.
3. From the ride menu change repeat depth during a nested workout. Check both clocks, the highlighted step, the progress ring and the countdown. Record the step and round numbers before and after each change.
4. Restart and check the saved choices. Reset only the HUD and verify the language is unchanged.
