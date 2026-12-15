<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0190: Use local 3D road axes in Video2GPX

Status: proposed on 2026-12-15

## Context

A terrain raster may sample the hillside or the ground beneath a bridge. Regione Campania publishes three-dimensional road centre lines with separate structure codes. Their elevations have gaps and can change abruptly between roads at different levels.

## Decision

Import the classified DBGT road geometry into one offline NumPy cache. Use the existing research dependency pyogrio for conversion and the existing pipeline dependencies for matching. A route may use the local cache without a network request. Include its content revision in both profile freshness checks.

Match by geometry and structure. Give plausible, continuous runs priority over the terrain estimate. Interpolate short gaps subject to a grade bound. Preserve the terrain profile elsewhere with a local height adjustment at transitions. Keep the final grade limit. Show the selected method and source attribution in diagnostics and exports. GPX elevations remain confined to the comparison described in [ADR 0187](0187-video2gpx-reference-elevation.md).

## Consequences

The [import procedure and limitations](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md#local-road-axes-in-campania) apply to the municipalities included in the cache. An update replaces that cache as a unit. The pipeline still needs the base DEM. A chart comparing an axis-derived result with that same axis measures consistency. Independent evaluation requires another source.
