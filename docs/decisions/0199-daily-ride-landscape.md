<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0199: A daily landscape on Ride

Status: proposed on 2026-12-16, on the maintainer's request.

## Context

The [backdrop](0122-a-picture-behind-the-greeting.md) showed the same dark mountain road whenever no route picture was available. Five lighter landscapes are available, with different horizons and road positions.

## Decision

The top bar bundles all five as WebP files. Each has a vertical crop chosen for the space between the menu and the fade. A route's pictures still take precedence in the [existing order](0133-climbs-summit-names-and-ai-pictures-for-scenic-routes.md).

On the first visit draw uniformly from the five scenes. On a new local day exclude the last choice and draw from the other four. Keep only the local date and index in WebView storage. Recheck at local midnight and when the view regains focus or visibility.

## Consequences

The choice survives a restart and works offline. If the WebView blocks storage, the choice lasts for the session. Devices choose independently. Wall time and randomness affect only the backdrop and never enter the simulation or replay.
