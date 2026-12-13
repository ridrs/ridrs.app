<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# HUD settings

## What riders see

Open **Settings → HUD** from the main screen or the ride menu. Changes apply immediately. **Reset HUD** restores just this panel. The general reset also restores the HUD.

- **Top centre** starts with time, distance and speed. Each position also offers power, heart rate, cadence, gradient, elevation and power as a percentage of FTP. Choosing a value already shown swaps the two positions. A dash means that the source or FTP is missing.
- **Gauges** previews sample readings against your scales. Enter whole numbers for either end. Leave an end blank for automatic scaling. Enter or leaving the field accepts valid values. An invalid pair keeps the last valid scale.
- **Red FTP marker** needs an FTP inside the visible power range. By default a workout target hides the marker. You can show both together or turn the marker off. **Ride averages** controls the average power and heart rate figures and their markers.
- **Workout steps** lets you show every step separately, group the innermost repeats (default) or show the two innermost levels together. Longer lists follow your current step. The step progress ring and the 3-2-1 countdown can be hidden independently.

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

The [scenarios](../../tests/features/ui/hud-settings.feature) check the ride after a restart, marker visibility, invalid ranges, swaps, missing data and nested clocks. See the [display check](../testing/manual-checks/settings.md) and [design decision](../decisions/0183-configurable-ride-hud.md).
