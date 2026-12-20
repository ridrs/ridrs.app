<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0233: Use a refined camera path for landscape playback and GPX export

Status: proposed on 2026-12-20.

## Context

The [landscape](0231-video2gpx-landscape.md) uses the displaced route to place the road. The camera can take a different line through a bend. In the Amalfi trial a truck distorted the video speed and an apex in a double bend displaced the station by over 20 m. A rigid registration of each camera block also failed when the local reconstruction changed scale.

## Decision

Reject brief high speeds against the three seconds on both sides. Check each turn correction against the curvature over 45 m on either side. Resume invalidates rotation when the speed gate changes and refinement when the turn check changes.

The [camera-path command](../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#refined-camera-path) imports the output of the separate fit. Use f5 for the available Amalfi segment. Its manually corrected station prior reduces the discrepancy at 208 s and improves the road overlap in the gap at 209–221 s. Overall road overlap is slightly lower than e12. This is a local research result with no independent GPS truth.

Check the video, route geometry, clock and poses before binding them to a finished run. Treat a speed ratio above 1.6 between consecutive COLMAP steps as a loss of continuous model support. The fit can still estimate the intervening poses. Label those spans as transitions. Keep the reconstructed plan and camera axes, with eye clearance relative to the current road height. The [preview](0232-video2gpx-landscape-preview.md) and Incyclist export use the same station correction. The road axis and the stored search result stay fixed.

## Consequences

The derived trajectory lives in the worktree's ignored data directory. Existing previews in developer mode can use it without rebuilding terrain. A new refinement, a different video or a changed road offset invalidates it. Outside the fitted interval the route model still supplies the position. A cut, a pose gap or a missing match interrupts interpolation.

The [automatic fit](0234-video2gpx-automatic-camera.md) extends this binding to new videos. The lateral road shift and camera roll response are still uncertain. The Nice–Monaco checkpoint needs a fresh end-to-end run before accepting the timing change.
