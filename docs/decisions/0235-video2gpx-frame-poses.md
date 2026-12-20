<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0235: Localise individual source frames between F5 anchors

Status: partly superseded by [ADR 0236](0236-video2gpx-visual-odometry.md).

## Context

The [F5 path](0234-video2gpx-automatic-camera.md) supplies four samples per second. A 60 fps recording has roughly fourteen additional images between two anchors. A small rotation during that interval can move a detail several pixels on a wall. Matching the route and reprojecting a visible point are distinct tests.

## Decision

Offer a separate frame pass on the current F5 path, including imported solutions. Keep the route, GPX exports and the original F5 solution unchanged. Work at the calibration resolution, preserve presentation timestamps and provide intrinsics scaled to the original resolution.

Track corners in both directions with pyramidal Lucas–Kanade. Reject failed tracks and exclude sky and traffic at the endpoints when cached labels are available. Triangulate in the landscape using the corrected endpoint poses. Require a baseline, parallax, positive depth and low endpoint error. Use one set of spatial tiles to estimate each intermediate pose with OpenCV PnP and RANSAC. Use disjoint tiles to check its reprojection. Reject poor coverage, implausible corrections and high residuals. Interpolate position and rotation within the interval on failure. Keep the source timestamp even when there is no route match. A cut or a missing anchor interrupts tracking.

At the end of the video or preview the last complete anchor can leave a fraction of a second uncovered. For up to half a second, estimate relative orientation and direction from the essential matrix on the fitting tiles and carry over speed from the preceding F5 interval. Require a consistent direction, positive depth and successful PnP checks including the final image. Stop at edits. Mark every accepted final pose as local, because the scale is estimated.

Store the results in bounded chunks and publish the directory only after a successful pass. Distinguish direct F5 anchors, intermediate frames with two supported endpoints, local estimates with weaker endpoints, interpolations and missing matches. A change to the original video, pose set, calibration, elevation at the anchors or analysis scope invalidates the association.

Reuse the previous overlapping block's labels only for identical encoded frames. Retain the local COLMAP points and their observations with each new reconstruction. Their scale is local. The points used for playback checks are triangulated again in the F5 world.

## Consequences

The [frame archive](../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#individual-source-frames) supports projection without rerunning the image analysis. Playback uses the refined pose on the video clock. The distance slider still follows the F5 path. The pass decodes the video again and needs no neural inference. No new runtime library is required.

Control observations share endpoints, calibration and tracking assumptions with the fit. They test local consistency on trackable surfaces. Absolute geographic accuracy, rolling shutter, digital stabilisation and whether an object is occluded require separate checks. Follow the [manual camera checks](../testing/manual-checks/video2gpx-camera.md) before using estimates to texture the world.
