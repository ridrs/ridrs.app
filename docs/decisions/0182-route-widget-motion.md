<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0182: Follow the presented ride on the route map

Status: proposed on 2026-12-13

## Context

The world reports a position every 5 m. The mini-map previously moved its camera at most once per second and chose a bearing at a vertex of a simplified track. At low speed the marker could sit still for seconds. On a tight bend the marker, the course and the camera could all move at different times.

## Decision

Use the same [presentation delay](0124-a-render-delay-of-150-ms.md) and frame clock as the road and video. Apply the track offset from world positions to that distance. Interpolate the centre on the original GPX. Ease each signed change of bearing over 20 m on either side of the vertex. The direction is a function of distance, so a stopped rider has a stationary map and a jump lands directly on the new heading.

Keep the pin at the padded centre of the [MapLibre map](0097-route-map-maplibre-and-openfreemap.md). Load the course once and colour the completed portion using projected line progress. Refresh the colour after 2 m of movement under the pin. The elevation trace clips its progress at the rider. The offline overview interpolates on its displayed line.

## Consequences

The world, recording and physics retain their existing rates. The mini-map draws more often while riding. A single course source avoids repeatedly sending the growing route to the map worker. The [expanded map](0179-maximize-the-route-map-with-m.md) retains its independent north-up view and controls.
