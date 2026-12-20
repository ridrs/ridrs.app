<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0236: Reconstruct the camera from image tracks and the matched road

Status: proposed on 2026-12-20. Replaces [the F5 solver](0234-video2gpx-automatic-camera.md) and changes the source of the [frame anchors](0235-video2gpx-frame-poses.md).

## Context

The earlier automatic path repeatedly segmented and reconstructed overlapping blocks. The separate frame pass decoded the video again. Projection needs local agreement across images and a metric position in the landscape. A monocular pair leaves the scale undetermined. A route match can supply scale but can also place a bend at the wrong time.

## Decision

Decode the original once. Track corners forward and backward through each quarter second. Save short tracks in temporary files and retain source timestamps, including frames outside the match. Split at edits, stops, gaps and changes of travel direction. Keep calibration, pose fitting and scale estimation on one set of image tiles. Other tiles supply checks for [individual frames](../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#individual-source-frames).

Use essential matrices with RANSAC and a robust epipolar fit for relative rotations and translation directions. Start from the route search focal length. Estimate two shared focal lengths by eliminating the local motion variables on sampled pairs. Match triangulated depths at the shared view to estimate ratios of consecutive steps. Discard ambiguous ratios and points with insufficient parallax.

Initialise the orientation by aligning integrated motion to the road and mean camera down. Jointly fit centres, rotations, stations and metric step lengths in overlapping windows with a sparse linearisation. Allow the station to move along the road and relax its prior when image motion disagrees. Constrain drift using road height, camera clearance, motion continuity and a weak roll prior. Missing links have less weight. Refine the intermediate poses from the same tracks by PnP. Publish the binding only once the archive is complete. A cancelled job keeps the previous binding.

The standard pipeline environment and FFmpeg suffice. There is no segmentation model, separate interpreter or local COLMAP run. Existing imports and previously saved fits remain readable. The automatic path never uses them to initialise the reconstruction.

## Consequences

This assumes a forward-facing camera with a stable lens and a matched route. Accumulated errors can bias heading, especially through long straight or low-texture sections. Moving objects that dominate most of the view may still pass geometric checks. Road width and skyline are no longer observed. The calibrated pinhole model does not resolve stabilisation crops or rolling shutter. Check the [comparison and limitations](../testing/manual-checks/video2gpx-camera.md) before projecting onto surveyed geometry.
