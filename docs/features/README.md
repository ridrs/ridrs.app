<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Features

What ridrs does, why it is hard and how it is solved, one feature per page. Each page follows the same order: what riders get, why it is hard, how ridrs solves it, what was measured, how to try it, and where to read further ([ADR 0145](../decisions/0145-documentation-for-developers-and-for-agents.md)).

| Feature | In one sentence |
|---|---|
| [Mobile main menu](mobile-main-menu.md) | Switch areas at the bottom and open global actions from the top right. |
| [Every ride replays identically](deterministic-replay.md) | Logical time and one input queue make every ride reproducible, continuable after a crash and comparable with today's code. |
| [Reviewing a completed ride](ride-history.md) | Open a calendar ride, compare intervals and records, repeat it or export FIT. |
| [Find training by available time](training-search.md) | Search courses by personal ride time, profile and local history or workouts by goal, load and zone. |
| [Video routes, timed for the display](video-routes.md) | The rider's distance chooses the frame, read far ahead in a worker, with computed in-between frames and a native HDR layer on the Mac. |
| [video2gpx](video2gpx.md) | A GPX track with the video's time for ride videos that have no GPS, from optical flow and the road network. |
| [The trainer follows the road](trainer-control.md) | Gradient, surface, virtual gears and ERG on FTMS and Zwift trainers, from one closed formula and without feeding back into the physics. |
| [A phone as the Bluetooth link](companion-bridge.md) | The companion app forwards raw Bluetooth traffic over Wi-Fi, paired by QR code, with both sides always agreeing on the state. |
| [Physics at 100 Hz, rendering at the display's rate](physics.md) | Measured power moves a virtual rider in fixed logical steps, one plugin per force, and every display frame reads an interpolated state without driving it. |
| [Values that arrive at their own rate](data-layers.md) | Every sensor's rate and freshness is learned, values are asked for at a time or a distance, and all estimation lives in two pure layers. |
| [The daily landscape on Ride](daily-landscape.md) | Five local landscapes alternate behind the greeting when no route picture is available. |
| [The route widget](route-widget.md) | The map turns with the road and the elevation profile tracks progress to the finish. |
| [HUD settings](hud-settings.md) | Preview the ride layout, choose up to five metrics, set route distance and adjust gauges and workout steps. |
| [Guidance below the ride facts](ride-guidance.md) | A single workout cue or the road to the next crest, below the three selected metrics. |
| [Structured workouts without loss](structured-workouts.md) | One canonical format for six workout formats, targets derived on replay, and a workout that halts and eases back in when the rider stops. |
| [An FTP test that shows its result while you ride](ftp-test.md) | A ramp test in watts from the rider's FTP that ends when they can no longer hold it, its FTP rising live by Kuipers, and a new FTP from any ride's best 20 or 30 minutes, adopted with one key. |
| [FIT without Garmin's SDK](fit-files.md) | An own FIT encoder and decoder, checked by the official SDK in tests only, so ridrs can stay open source. |
| [Everything is a plugin](plugin-architecture.md) | More than a hundred plugins that talk only through contracts, resolved and isolated by the core, with the boundaries checked on every lint. |
| [intervals.icu and Strava, without waste](training-platforms.md) | Plans in, rides out, no secret in the app, a request budget by design, and changes pushed through a sealed mailbox. |
| [No pointer needed on the bike](keyboard-and-controller.md) | The ride path works with arrows, Enter and Back or a controller, with spatial navigation and one visible focus. |
| [A garage with real drivetrains](garage.md) | Eight groupset families shifted as the originals shift, frozen into each ride, with honest values for the gearing. |
| [Quality you can check](quality.md) | Strict scenarios written first, simulated hardware and services, and rules enforced by code on every check. |
