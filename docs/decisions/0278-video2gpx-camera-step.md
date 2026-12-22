<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0278: Fit the optional camera path before writing the result

Status: proposed on the maintainer's request. Supersedes [ADR 0237](0237-video2gpx-hybrid.md) and [ADR 0244](0244-video2gpx-fusion.md). Updates [ADR 0236](0236-video2gpx-visual-odometry.md).

## Context

A fit started from the landscape could change an exported GPX after the result had already been displayed. Calculating the camera requires a matched route and the original frames. Building the landscape first adds a dependency on terrain coverage.

## Decision

Offer an opt-in during setup. Fit the full recording after refinement. Reuse local elevation when available, otherwise solve with relative road height. Keep the trajectory and dense observations together in the project. Apply the same shot boundaries, stations and frame centres to the one-second result and the GPX raster. Preserve modelled positions outside the fit. Save the finished GPX with the result.

The landscape shows the mapped road, LiDAR terrain and all supported OSM streets. The video clock drives the camera. The preview duration only selects the displayed portion. Remove the point cloud and alternative reconstruction meshes from the viewer.

## Consequences

The default run skips the camera step. Changing the option reuses the matched route. A manual route edit invalidates the camera fit and immediately publishes the edited road model. Rerun from step 7 to fit the edited route. Absolute position depends on the matched road, lens and elevation data. The [manual checks](../testing/manual-checks/video2gpx-camera.md) distinguish consistency with archived poses from geographic accuracy.
