<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0204: Search the live catalogues by training time

Status: proposed on 2026-12-16

## Context

A rider has an hour and wants a hilly course in France. Video running time depends on the camera rider. A GPX may have no duration at all. The saved ride index from [ADR 0111](0111-a-rides-summary-in-its-file-name.md) has dates and names but no course identifiers. Two workouts can have the same title in different libraries.

## Decision

Use the global search dialog for both catalogues. Apply an inclusive time ceiling and show the closest fits first. Resolve route estimates with the existing steady speed model at 70 % FTP, including descending stretches. Use the existing workout metrics and the selected profile for zone membership. Keep the query and filters local to the dialog except for the existing remembered kind and recent searches.

Pass identifiers with screen navigation. The receiving area opens its regular details. The shell carries immutable string parameters without interpreting them. No selection is sent to a running ride.

Index local courses on demand. The history provider reads the running states of each sealed recording once, using its session identifier to exclude prior rides. It caches the distinct courses by file path and publishes them with the history. Missing data stays unknown until indexing completes.

## Consequences

The catalogue can answer queries offline from available app state. The first search on a device with many saved rides can take time to classify the history. The search remains usable while that work runs. A visit counts even if the rider turned off the course before its finish. The estimate assumes steady effort and a standard bicycle. It does not predict stops, changes in effort or workout targets.
