<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0191: Verify road elevations with connected paths, LiDAR and video

Status: proposed on 2026-12-15

## Context

A nearest road can be a side street. Long gaps in the alignment can put terrain samples on a cliff. Even a connected 3D road can carry the height of a crossing railway. Camera pitch captures grade changes as well as vehicle and camera motion.

## Decision

Keep [3D road axes](0190-video2gpx-road-axes.md) as the preferred source. Search between reliable endpoints using shared 3D nodes, direction, distance and relative progress. Check the resulting paths against local LiDAR terrain sampled along the proposed alignment. Preserve the driving line and video timing.

Use constrained line voting over several distances to find coherent heights across the road. Use strong support to fill unprotected gaps. Replace a false crest at an underpass only when a mapped rail deck, LiDAR anchors and both video pitch estimates corroborate the level conflict. Mark other disagreements for review. Keep GPX hint elevations outside estimation and validation.

Store local vector and raster caches separately. The offline converter uses pyogrio for DBGT and Rasterio 1.5.2 (BSD-3-Clause) for the MASE GeoTIFFs. Rasterio respects the raster mask and affine transform. A new TIFF decoder would duplicate that conversion work. The packaged pipeline reads NumPy arrays with its existing runtime libraries. Content revisions invalidate old profiles.

## Consequences

The [procedure and limitations](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md#checking-the-road-level) include the display and export checks. Additional evidence costs CPU and disk space. Old projects without rotation data remain usable. Confidence is an ordinal indication of agreement. Independent measurements on other routes are needed to quantify accuracy.
