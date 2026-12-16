<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Guidance below the ride facts

## What riders see

The three [chosen ride facts](hud-settings.md) stay put. They start as time, distance and speed. Look left for the workout plan and right for the route. Look just below the ride facts for the next adjustment or the crest ahead.

| Situation | What to look for |
|---|---|
| Cadence too low or too high | An up or down arrow and the cadence to aim for. The dial highlights the target until you reach it. |
| [FTP ramp test](ftp-test.md) | The step and its target, then the live estimate and finally the result. |
| A steady power target with ERG off | One small adjustment in watts. A check mark means you are close enough. |
| A power ramp without a cadence correction | The target at this second. The workout list shows the two ends of the ramp. |
| A change of effort | The double chevron means **next**. A signed number is the change in watts when the step turns over. |
| Rolling road | The live gradient, your position on the profile and either elevation or the distance to a crest or climb. |
| Categorised ascent | The whole climb, its name and category, the vertical gain and the distance to the summit. The mountain symbol switches to seconds in the last ten seconds. |

## Why the timing matters

A correction during a trainer adjustment can set the rider chasing watts. An early preview can take over a short sprint. A predicted summit at the end of the available track can leave a rider climbing long after the countdown.

## How guidance works

- The workout takes priority over terrain. On a timed step, a short trail moves clockwise from the top centre, once around the card. The border closes in the final 5%. The same colour fills the active row from the left, behind the time and target. Both stop when the step clock stops. Before the first ride data arrives, the centre can show the step prescription. During a pause or workout halt, guidance stops.
- Cadence outside the requested range takes priority over power corrections. A single rpm target allows two rpm either way. In range or without a reading, the target disappears from the centre and the dial. Power guidance continues as usual. The HUD does not preview the next cadence target.
- Manual power corrections use the last three seconds of samples, wait three seconds after a step begins and allow the larger of 5 W or 3% of the lower target. Adjustments to the nearest edge round to 5 W. ERG suppresses manual power corrections.
- An upcoming change can take over for the last ten seconds at most, capped at one third of the timed interval. It compares the end of this step with the start of the next, including repeats and intensity. The last step counts down to the end of the workout.
- The local profile looks up to 100 m back and 500 m ahead. A crest must rise and fall at least 3 m over the surrounding 150 m on each side, with shoulders on both sides to reject isolated spikes. A categorised climb has a known start and summit. Its final time estimate uses current speed and returns to distance if the rider stops.

## What was checked

The [workout player scenario](../../tests/features/ui/workout-guidance.feature) follows a 100–220 W ramp through 160 W at halfway and into a 160 W recovery. The [terrain scenarios](../../tests/features/ui/current-segment.feature) check the approach, summit countdown, descent and a separate uncategorised crest.

## Try it

Ride an interval with a cadence target and change your rhythm. Compare the arrow with the left panel, then watch it give way to the double chevron. On a hilly route without a workout, follow the marker to the crest. See the [display check](../testing/manual-checks/ride-guidance.md) and [design decision](../decisions/0180-ride-guidance.md).
