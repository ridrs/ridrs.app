<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0132: The Me Page as a Performance Profile

Status: accepted on 2026-12-01 by the maintainer, who had asked for it with a visual reference for the redesigned Me dialog; in the review before the merge the maintainer took out the total distance, the FTP level bar and the services' brand logos (below). The Edit toggles were replaced by editing in place and the ride statistics removed ([ADR 0141](0141-the-me-page-edited-in-place.md)). Builds on [ADR 0074](0074-the-kinetic-look.md), [ADR 0075](0075-data-sources-for-the-athlete-profile-and-the-training-plan.md), [ADR 0078](0078-drafts-for-external-data-sources-and-request-budget.md), [ADR 0082](0082-zones-in-the-athlete-profile.md), [ADR 0116](0116-strava-integration-and-upload-targets.md) and [ADR 0126](0126-the-garage-as-a-studio.md).

## Context

The Me area (`ui-area-me`) rendered in the 960 px dialog as a single vertical stack of steppers, inline `<input>` rows for every power and heart rate zone, a placeholder "Activities" card, and plain stacked connection boxes. The maintainer asked for a game-inspired cycling performance profile in the Kinetic look, using the full wide dialog without an avatar, personal name, or extra sidebar.

## Decision

- **Wide studio dialog, no personal identity header.** `MeArea` marks its root with `data-dialog-wide` (up to 1120 px, ADR 0126) and keeps the Preview badge and subtitle ("Your profile, your zones and your rides."). It shows neither an avatar nor `athlete.profile.name`.
- **Header ride statistics from existing history.** Alongside the Progress and FTP panel, a strip shows the total rides and the total riding time across the merged `training.history` providers (`mergeCompleted`, ADR 0076), replacing the old "Activities" placeholder section. There is no total distance: `CompletedWorkout` carries none, and only rides recorded by ridrs in the current run have one, so the figure would be missing or too low for almost every rider.
- **Read-only overview first; explicit Edit toggles.**
  - **Progress and FTP** displays FTP as the primary display figure and a row of Weight, Max HR and W/kg. It does not rate the rider's level: a bar scaled by a formula without a source would read as a judgement no one made. Pressing **Edit profile** (`aria-pressed`) switches the panel to the existing steppers (`Raise`/`Lower` FTP, Weight, Max HR).
  - **Training zones** places **Power zones** and **Heart rate zones** side by side as compact, colour-coded overview tables (zone number, accessible zone-ramp colour dot matching the workout chart's ten-slot ramp, zone name, and upper watt limit or heart-rate range in bpm). Pressing **Edit power zones** or **Edit heart rate zones** switches that card to `ZonesEditor` (name and bound inputs, add, remove, reset to defaults).
  - Draft handling (ADR 0078) is unchanged: `Save` and `Discard` stay visible whenever a remote source is writable or a draft is open, even if an edit toggle is closed, and `Back` moves focus to `Save` while a draft is open.
- **Horizontal connected-service cards and Manage connections.** The `Connected services` section spans the full width, offers **Manage connections** (opening `settings` when `ui-settings` is present), and lays out `me/connection` contributions side by side. `ui-strava` and `ui-training-plan` (`intervals.icu`) render horizontal integration cards with a neutral mark (an activity line for Strava, bars for intervals.icu), not the services' logos: Strava's marks may be used only as the files and in the ways its brand guidelines give, a green status dot when connected, `"<service> · Connected as <name>"` / `"Not connected"`, and their existing Connect, Reconnect, Refresh and Disconnect actions.

## Consequences

- `me-profile-dashboard.feature` proves the wide dialog, the absence of avatar and personal name in the profile header, the ride statistics, the overview rows, the Edit toggles, and `Manage connections`.
- Scenarios that step profile values or edit zone inputs in Me press `Edit profile`, `Edit power zones`, or `Edit heart rate zones` first; read-only profile and connection scenarios stay as they were.
