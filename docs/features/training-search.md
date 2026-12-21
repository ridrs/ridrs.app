<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Find training that fits the time available

On **Ride**, find **Route or country** below the next ride. Open **Filters**, select **≤ 60 min** under **Duration**, then choose **Hilly** under **Terrain** and **France** under **Country**. Each section shows the longest estimated rides within the hour first. Leave the name field empty to browse them all. Select a result to open its regular details, including download options.

On **Training**, find **Workout, goal, folder** below the calendar. Each page keeps its own query and filters as you switch between them.

## Setting a range

Choose **≤ 30 min**, **≤ 60 min** or **≤ 90 min** to replace the duration range with a time limit. Press the same shortcut again to clear it.

Move the left handle to set a minimum and the right handle to set a maximum. Both limits count. For example, set 30–60 min and 10–40 km. A route of exactly 40 km qualifies if its duration also fits. A route without a known or estimated duration drops out. Drag back to 0 and ∞ to clear one range. Choose **Any** to clear a category. **Reset** clears the query and all filters.

With **Filters** open, press Down on its button to focus the first duration handle. Up from that handle returns to **Filters**. Left and Right change the focused limit. Up and Down move between handles and controls. Enter moves forward. Duration changes in five-minute steps up to six hours. The first two hours take up more of the scale for finer control. Use **Page Up** and **Page Down** to jump between scale marks.

## Finding a name

Search on Ride and Training, in the briefing and in the ride menu accepts parts of a name in any order. Type **3x12 sweet** for **Sweet Spot 3×12** or **premol** for **Prémol**. Include a separate hyphen to specify direction, as in **Marburg -**. Press Down after typing to focus the first available match. **Clear search** keeps your filters.

On Ride, combine a title fragment with a country, for example **France petit** or **Frankreich petit** when using German. On Training, combine a name with a workout goal or folder. Use the complete label. For example, **sweet** finds titles containing that word, while **sweet spot** also finds workouts with that goal. Press Enter in the field after typing to focus the first match, then Enter again to open it.

The search bar shows the result count. **Filters** opens a panel directly below the field. The cards keep their width. Open a category and use the arrow keys to highlight an option. Enter selects it. Escape closes an open list. Choose **Filters** again to keep your selections and close the panel. To go straight to the first match, choose the button showing the number of results. On Training, Back from the panel restores the entire workout library.

Close the panel to see every active filter. Press the × on a value to remove just that filter. If your query and filters return no results, **Clear filters** keeps the query.

The results show elevation profiles and workout intervals when available and space permits. In the briefing and during a ride, filtering keeps your current choice. Check the selection next to **Confirm** before applying it.

## Choosing a route

The camera rider's pace can be very different from yours. Search estimates each stretch of the elevation profile at 70 % of your selected profile's FTP, with your weight (75 kg if missing) and a 10 kg bicycle. Without FTP it uses the catalogue time, or 140 W for a course without a time. Without an elevation profile it spreads the climb over the distance. Allow extra time for breaks. Open-ended courses drop out under a time limit.

- Hilly means at least 10 m of climbing per kilometre. Uphill grade averages only the rising stretches. A descent back to the start cannot cancel a climb.
- Video coverage measures how much of the route has video. Offline availability requires the course and all its videos to be local. A cached stream still needs the network.
- **Last ridden** orders courses by their last visit in rides saved on this device. **Unridden** shows courses absent from those rides. The first search builds this history in the background. A missing or unreadable history leaves unconfirmed courses unclassified.

## Choosing a workout

The small chart beside a workout shows the planned effort over time. Blue and cyan are easier steps, green and lime are tempo and threshold, and orange and red indicate harder intervals. A ramp takes the colour of its mean target. Percentage targets work without an FTP. Steps with no power target and watts without an FTP remain grey. The preview uses a common scale across workouts. The zone filter uses your own profile.

On **Training**, open **Filters** to set a duration, training goal, load in TSS and power zone. If multiple libraries are available, choose a source. A workout matches any zone it spends time in, including recovery intervals. Set FTP in your profile to use personal zones. Workouts with an unknown value drop out when that filter is active. Templates are listed at their usual length. The details allow length changes where supported.

## What was checked

The [GPX scenario](../../tests/features/ui/search-video-coverage.feature) checks that a route with 50 % video coverage becomes available offline after downloading its video. The [search scenarios](../../tests/features/ui/training-search.feature) exercise the Scenic fixture, the Sweet Spot workout and a saved ride after restarting. The [route estimate tests](../../packages/ride/src/route-estimate.test.ts) compare different FTPs and rider weights on the same road. These are model checks. The time estimate has no measured accuracy guarantee.

See [the filter design](../decisions/0255-visible-catalogue-filters.md) and [the display check](../testing/manual-checks/training-search.md).
