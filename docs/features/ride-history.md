<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Reviewing a completed ride

Open a checked ride in Training, in the week or the large calendar. A shared time cursor shows power, heart rate, cadence and virtual speed at the same second. Select a step to shade it in every graph and place the cursor at its midpoint. Select it again or choose **Full ride** to return to the averages. Back returns to the ride in its calendar.

## Where was the rider?

With at least two recorded positions the map sits beside the ride totals. The green line follows the recorded course from the start marker to the finish flag. Selecting a step highlights that stretch in cyan. The white dot follows the time cursor, using the closest recorded position within five active seconds. **Expand map** gives the route more room. Shrinking it keeps the selected step.

The map uses the same [OpenFreeMap tiles as the ride](../decisions/0097-route-map-maplibre-and-openfreemap.md). The tile provider sees the device IP address and the region viewed. Offline or without WebGL the track remains visible on a grid. A ride without a recorded track keeps the compact totals.

## What makes a comparison useful

The plan can change after the ride. A rider can skip a step, change the target or finish early. Ridrs reads the recorded step transitions and trainer targets. A row shows the active duration, mean target, mean power and the difference between the two displayed watt values. Missing readings show a dash. Zero watts counts as a measurement.

## How to read the records

Compare this ride's best continuous 5 seconds, 1 minute, 5 minutes and 20 minutes with the best for each duration on this device. A star marks a positive best matched or set by this ride. The bar shows the fraction of that record reached. Rides in the bin do not contribute. A short ride may qualify for only some durations. The comparison starts on opening a ride and may still be running while the timeline is available.

## Checked examples

A recorded 200 W target at 190 W shows a difference of −10 W. Automated checks also cover a ramp, a skipped step, sensor gaps, a pause and an early finish. A separate export check removes the automatic FIT copy and reads the regenerated activity with the Garmin SDK.

## Try it

Choose **Ride again** for the opening course and the recorded workout. With both available, **Route only** leaves the workout out and **Workout only** selects a free ride. The briefing lets you check the choices before starting. The workout uses the original watt targets. Changes of course during the original ride are not replayed.

**Export FIT** opens the normal file chooser. If an activity exists only at an external provider, the calendar shows the summary it supplied. Detailed graphs, records, repeat and FIT export need a local recording.

See the [architecture](../architecture/recording-and-replay.md#analysis-of-a-completed-ride), [UI scenarios](../../tests/features/ui/ride-history.feature) and [manual check](../testing/manual-checks/ride-history.md).
