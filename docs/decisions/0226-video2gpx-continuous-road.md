<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0226: A continuous road beside the video clock

Status: proposed on 2026-12-18 at the maintainer's request.

## Context

A forward edit skips real road. A stationary camera skips no metres. A timed GPX alone cannot represent both cases without inventing timestamps on the missing road.

## Decision

Video2GPX exports a second, untimed GPX along the reconstructed driving line, with the current height profile. Distances use the rounded exported coordinates and the same spherical metric as the ride. The editor reviews the transitions and the pipeline rebuilds and checks the reviewed revision when writing the package. Disconnected paths, unexplained jumps and reversed positions need correction or a shorter selection. The original timed GPX and the existing Scenic JSON remain available.

The new ZIP contains the classic Scenic payload, `road.gpx`, `playback.json` and `manifest.json`. The latter lists the sizes and SHA-256 digests of the other files. Version 1 of `ridrs-video-playback` covers the road in consecutive half-open intervals. Video anchors are pairs of increasing road metres and absolute original seconds. Adjacent clips can skip time at a shared metre. A road interval has a reason and no anchors. No film or review images leave the project in this format.

### Publication and offline use

The Scenic admin accepts either the existing JSON or the ZIP. It checks the archive, the movie identity, the sync against the current job, the geometry and the clock. It stores both new files in R2 under the archive digest before changing the sync, its localization metadata and the undo log together in D1. A hash mismatch hides the extension. The [catalog](../formats/scenic-ride-catalog-v1.md) keeps one offer, its existing download and visibility rules.

The Scenic source resolves that offer through the usual movie downloader. It verifies both files in a revision directory before moving the local active marker. It retains the previous pair for interrupted rides. The route world reads the requested revision and reuses the existing route player. Its own film needs no projection. Placement along a different GPX projects each clip separately.

### Riding and export

The road supplies distance, position and gradient even where there is no image. A recorded road-only interval of at least 300 m with another clip ahead can offer a skip while riding. The rider has to confirm it after the next decoder has an image ready. Staying on the road is the default.

The activity validates the session, route, revision, current road metre and destination. The accepted state fixes the origin and destination, the unchanged odometer, the number and cumulative distance of jumps and the landing gradients. Observations from before a jump expire. The summary keeps skipped metres separate. After any accepted skip, [FIT export](../architecture/fit-export.md) omits geography for the whole ride to avoid a straight line or false ascent over the gap. A media failure or an unaccepted request leaves the recorded positions intact.

## Consequences

The desktop and CLI use one Python implementation. In developer mode the configured pipeline must include the new command. A new pipeline hash can require a new elevation calculation. Existing clients can keep using the timed GPX. The FIT rule loses the ridden parts of the map on skipped rides. Keeping old editions costs additional local storage.
