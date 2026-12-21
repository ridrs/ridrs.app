<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0240: Identify the search catalogue and compare workout intensity

Status: proposed on 2026-12-18

## Context

The [global search](0238-shared-training-search.md) can show either catalogue. A rider wants to recognise the active catalogue and compare the effort of several workouts in a short list. A personal FTP may be missing even when the workout specifies all its targets in percent.

## Decision

Give each catalogue a [dedicated decorative panorama](../../packages/ui-selection/src/area/assets/pictures/README.md) inside the existing search header. Leave the mixed search plain. Keep the micro chart beside the workout name and give it 40% of the card’s inner width on desktop.

Add the optional `intensityColours` input to [the workout chart capability](0083-ui-capabilities-with-typed-input.md) for micro previews. Use the fixed default power bands for relative targets. A ramp takes the mean of its endpoints. Convert watts only with the athlete’s FTP. Leave unknown efforts neutral. Never supply a made-up rider profile.

## Consequences

The global dialog can display colourful intervals before profile setup. Other chart consumers keep their existing colours. Personal time in zones, filtering and workout execution are unchanged. The two pictures are independent of route media and do not imply that a specific road or venue is available.
