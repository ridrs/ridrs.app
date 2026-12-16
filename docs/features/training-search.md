<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Find training that fits the time available

Open **Search** in the top bar. Choose **60 min**, **Routes**, **Hilly** and **France**. The longest estimated rides within the hour appear first. Leave the name field empty to browse them all. Select a result to open its regular details, including download options. Select a filter again to remove it, or use **Reset**. The time control adjusts in five-minute steps up to six hours. With a time budget, a result must have a known or estimated duration. Country filters require a country in the offer.

## Choosing a route

The camera rider's pace can be very different from yours. Search estimates each stretch of the elevation profile at 70 % of your selected profile's FTP, with your weight (75 kg if missing) and a 10 kg bicycle. Without FTP it uses the catalogue time, or 140 W for a course without a time. Without an elevation profile it spreads the climb over the distance. Allow extra time for breaks. Open-ended courses drop out under a time limit.

- Hilly means at least 10 m of climbing per kilometre. Uphill grade averages only the rising stretches. A descent back to the start cannot cancel a climb.
- Video coverage measures how much of the route has video. Offline availability requires the course and all its videos to be local. A cached stream still needs the network.
- **Last ridden** orders courses by their last visit in rides saved on this device. **Unridden** shows courses absent from those rides. The first search builds this history in the background. A missing or unreadable history leaves unconfirmed courses unclassified.

## Choosing a workout

Switch to **Workouts** to keep the time budget and choose a training goal, load in TSS and a power zone. A workout matches any zone it spends time in, including recovery intervals. Set FTP in your profile to use personal zones. Workouts with an unknown value drop out when that filter is active. Templates are listed at their usual length. The details allow length changes where supported.

## What was checked

The [GPX scenario](../../tests/features/ui/search-video-coverage.feature) checks that a route with 50 % video coverage becomes available offline after downloading its video. The [search scenarios](../../tests/features/ui/training-search.feature) exercise the Scenic fixture, the Sweet Spot workout and a saved ride after restarting. The [route estimate tests](../../packages/ride/src/route-estimate.test.ts) compare different FTPs and rider weights on the same road. These are model checks. The time estimate has no measured accuracy guarantee.

See [the design decision](../decisions/0204-search-by-training-time.md) and [the display check](../testing/manual-checks/training-search.md).
