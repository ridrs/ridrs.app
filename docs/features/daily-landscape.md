<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# The daily landscape on Ride

## What riders see

When no route picture is available, the greeting appears over one of five landscapes. The picture stays the same all day, including after a restart. The next local day brings a different one.

On wide screens the greeting appears in solid white above a short lime line. The two diagonal bands sit farther left, leaving more of the landscape visible. The darker Next Ride panel extends across both bands and fades into the picture on the right.

## How it works

The road must remain visible above the dark fade at different window sizes. Each [bundled picture](../../plugins/ui-main-top-bar/client/assets/pictures/README.md) has its own crop. The app chooses randomly, leaving out the last selection. It remembers the date and choice on this device. When local storage is unavailable, the choice lasts for the session.

## What was checked

The [hero scenarios](../../tests/features/ui/home-hero.feature) cover midnight, reloading the screen, route credits and the fallback when a route picture fails to load.

## Try it

Open Ride without a route, choose a route with a picture and remove it again. The same landscape returns. Leave Ride open over midnight to see the next choice.

See the [display check](../testing/manual-checks/daily-landscape.md) and [ADR 0199](../decisions/0199-daily-ride-landscape.md).
