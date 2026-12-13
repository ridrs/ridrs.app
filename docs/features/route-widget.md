<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# The route widget

## What riders see

At the top right the map turns beneath a fixed rider marker. White shows the way ahead and lime shows the road already ridden. The same colours mark progress on the elevation trace. The fill shows the gradient, with the strongest colours ahead. The flag marks the distance remaining next to the total. Below 100 m the countdown switches to metres.

## Why turns are difficult

On a slow climb several seconds can pass between position reports. A single GPS point can represent a sharp change of direction. On a road ridden in both directions a pair of coordinates can refer to two different places in the ride.

## How it works

The widget follows the same interpolated distance as the landscape. The world supplies corrections for a video cut or a route joined partway through. Each turn starts gradually before the bend and settles as the rider leaves it. Without tiles the whole track stays visible and the dot moves along it.

## What was checked

The [route scenarios](../../tests/features/ui/route-box.feature) exercise movement after 3 m without another world report, a video cut, a return leg and the final metres. [Geometry tests](../../plugins/ui-hud-gauges/client/route.test.ts) cover repeated points, crossing north and turning back on the same road.

## Try it

Ride slowly into a hairpin. Press **M** or click the map for the overview. Press **M** again to return. Click the elevation profile to jump along the route.

## Further reading

[Camera motion](../decisions/0182-route-widget-motion.md) and [the display check](../testing/manual-checks/smooth-rendering.md#route-widget).
