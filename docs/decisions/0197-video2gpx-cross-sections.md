<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0197: Check unresolved road grades with LiDAR cross sections

Status: proposed on 2026-12-16

## Context

A short warning can sit inside a longer erroneous rise. The first pair of endpoints can then preserve the error. A displaced route can also sample a bank alongside the carriageway. Both cases occurred on the Amalfi route after the [road grade checks](0195-video2gpx-axis-grades.md).

## Decision

Revisit only open coverage or mismatch cases with local road axes and terrain. Sample across the road and count at most one quiet strip per station. For a suspect ramp, seek unambiguous direct road heights beyond the warning, prefer similar offsets and smooth joins, and retain the LiDAR grade between them. For a nearly level displaced road, require a connected axis with much better road surface coverage and terrain support for a straight connection.

Compare the rounded profile with all measurable strips over 50 m. Require improvement both on the matching strips and across all observations. Keep the [confidence threshold and crest safeguard](0194-review-elevation-by-route.md). Protected structures, level conflicts and strong video contradictions veto a change. GPX elevations remain outside the calculation.

## Consequences

The [same checks](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md#second-pass-road-cross-sections) run during profile calculation and direct export. Batch the additional tile reads for the eligible windows. A widened interval has its own geometry key and alternatives. Author edits retain their saved bounds and take precedence over the calculated default. Reset reuses the calculated default. The terrain observations share a source with the anchor line, so agreement measures internal consistency. Independent survey accuracy remains unknown.
