<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# HUD settings

## What riders see

Open **Settings → HUD** from the main screen or the ride menu. The centred dialog keeps its size and menu. On desktop the controls open to the right of the menu. The sample ride surrounds the controls. Select a panel or dial directly, or use the matching button in the editor. The selected display has a bright outline. Changes apply immediately, including during a ride.

**Done** returns to the HUD overview. Select any other tab to leave the preview. **Reset HUD** restores all HUD defaults. The general reset also restores the HUD.

- **Top centre** starts with time, distance and speed. Use × or choose **Empty** to clear any position, including the last reading. The other readings stay in place. Clearing the last reading hides the metric row and keeps your positions available in Settings. Choose a metric in a blank position to fill it. **Add metric** fills the first blank or adds a fourth or fifth position. If the last position is empty, **Remove empty position** lets you shrink the layout back to three positions. The step progress ring also lives here. Each position also offers power, heart rate, cadence, gradient, elevation and power as a percentage of FTP. Choosing a value already shown swaps the two positions. An empty position stays blank. A dash in a selected metric means that the source or FTP is missing.
- **Route** starts with remaining distance beside the total. You can show the distance ridden beside the total, any of the three figures alone, or hide the readout and keep the map and elevation profile.
- **Power**, **Heart rate** and **Cadence** show sample readings against your scales. Enter whole numbers for either end. Leave an end blank for automatic scaling. Enter or leaving the field accepts valid values. An invalid pair keeps the last valid scale.
- **Red FTP marker** needs an FTP inside the visible power range. By default a workout target hides the marker. You can show both together or turn the marker off. **Red LTHR marker** adds the same reference on the heart rate dial when your lactate threshold heart rate is within range. It starts off. Each dial has its own **Average marker** switch for the white triangle. Both start with your previous shared setting. Both averages stay visible as numbers.
- **Workout steps** lets you show every step separately, group the innermost repeats (default) or show the two innermost levels together. Longer lists follow your current step. Turn off the 3-2-1 countdown here to keep the step clock visible through the last seconds.

## Why the range matters

A 65–115 rpm scale gives more room to distinguish small changes around 90 rpm. Outside the chosen range the arc stops at the edge while the number and zone still describe the reading. The trainer follows the original target. A narrow scale can hide a marker.

## Limits and behaviour

| Gauge | Allowed endpoints | Automatic scale |
|---|---|---|
| Power | 0–3000 W | From zero through the FTP zones, or 0–600 W without FTP |
| Heart rate | 0–250 bpm | Based on profile zones and maximum heart rate, or 60–200 bpm without zones |
| Cadence | 0–300 rpm | 0–150 rpm |

The ends must be at least 10 units apart. A single manual end moves the automatic end if necessary to maintain that gap.

## How to try it

Set a cadence window and compare the preview with a ride. In a workout with two sets of four efforts, choose **Two levels**. During effort three of the second set, look for **2/2** and **3/4** with independent clocks. The step number in the footer counts every interval in all rounds.

The preview uses the ride positions in the current window. On narrow or very short screens the sample shrinks to keep the controls usable. The preview combines readings from different ride modes. The gear and the FTP estimate illustrate where those values appear when available. The map uses an example track and requires no network connection.

The [scenarios](../../tests/features/ui/hud-settings.feature) check the ride after a restart, marker visibility, invalid ranges, swaps, missing data and nested clocks. See the [display check](../testing/manual-checks/settings.md) and [preview design](../decisions/0203-hud-settings-panel.md) and [empty positions](../decisions/0206-empty-hud-positions.md).
