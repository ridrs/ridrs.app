<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Features

What ridrs does, why it is hard and how it is solved, one feature per page. Each page follows the same order: what riders get, why it is hard, how ridrs solves it, what was measured, how to try it, and where to read further ([ADR 0145](../decisions/0145-documentation-for-developers-and-for-agents.md)).

| Feature | In one sentence |
|---|---|
| [Every ride replays identically](deterministic-replay.md) | Logical time and one input queue make every ride reproducible, continuable after a crash and comparable with today's code. |
| [Video routes, timed for the display](video-routes.md) | The rider's distance chooses the frame, read far ahead in a worker, with computed in-between frames and a native HDR layer on the Mac. |
| [video2gpx](video2gpx.md) | A GPX track with the video's time for ride videos that have no GPS, from optical flow and the road network. |
| [The trainer follows the road](trainer-control.md) | Gradient, surface, virtual gears and ERG on FTMS and Zwift trainers, from one closed formula and without feeding back into the physics. |
| [A phone as the Bluetooth link](companion-bridge.md) | The companion app forwards raw Bluetooth traffic over Wi-Fi, paired by QR code, with both sides always agreeing on the state. |
