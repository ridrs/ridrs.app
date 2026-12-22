<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Mobile main menu

Run the main app on a phone with system bars visible. Record the OS, screen size, orientation and screenshots of Ride and the open menu.

1. Check that the logo, menu and area tabs clear the system bars. Compare both edges of Next Ride, search and the import cards. Scroll to the last item.
2. Open Training and the menu. Tap outside, then repeat with Back. Both leave Training selected. Open Devices, close it and check the menu button receives focus with a keyboard.
3. Drag a removable training item. Verify that the bin appears, then cancel the drag and verify that it disappears.
4. Rotate to landscape. Check that all menu entries are reachable. Compare the bottom tabs with the desktop menu below.

## Desktop comparison

In a wide window, switch from Ride to Training and back. Record the window width and a screenshot of each state. Check that the selected icon and label are white with no surrounding frame. The yellow-green light should fade into the divider on both sides. Move focus with the arrow keys. Only the focus ring should move until Enter selects the other area. Repeat at 900 px and at 400 px. At 400 px, check that the light stays under the label above the row of actions.

The [area scenarios](../../../tests/features/ui/app-areas.feature) check the selection and its style rules.

The [mobile scenarios](../../../tests/features/ui/mobile-menu.feature) cover navigation without a display.
