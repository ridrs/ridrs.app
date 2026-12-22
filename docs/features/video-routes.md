<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Video Routes, Timed for the Display

## What Riders Get

On the first ride after the [range validation update](../decisions/0256-verified-video-ranges-and-native-playback.md), connect to the internet to refresh older streamed videos. Videos already saved for offline use stay available. A download interrupted at its last byte may restart from the beginning. On Macs without native frame access the route world uses the canvas.

Some Scenic videos include a [continuous road](../decisions/0226-video2gpx-continuous-road.md). Across a camera cut the trainer follows the road. A message in the middle of the screen counts down the remaining metres, for example “Video resumes in 33 m”. Pausing hides the message until you resume. It disappears when the picture returns.

Keep riding to cover the full distance. For a gap of at least 300 m, **Skip gap** appears at the lower left once the next clip is ready, in the same place as **Skip intro**. Selecting it opens a warning with **Keep riding** selected. If you confirm the skip, the summary separates the skipped metres and the [FIT file](fit-files.md) leaves out positions and elevations for the entire activity.

- **Real roads on video:** the climbs of the Vercors, the Amalfi coast, valleys in Germany. The routes come from [ridrs Scenic](../../web/scenic/README.md), from the rider's own Incyclist packages, or from a video download.
- **The video follows the rider exactly.** It moves as far as the rider moved, not at the camera's speed. Fast or slow, the picture never runs away and never lags behind.
- **The trainer follows the road:** the video's track sets gradient and surface ([trainer control](trainer-control.md)).
- **Smooth where riders are slow.** Where a rider would see few different frames (a steep climb filmed from a car), ridrs computes the frames in between after the download.
- **Save the road with the ride.** On the Mac, screenshots include the visible video or 3D road beneath the ride controls. The 3D picture needs the [updated Godot project](../decisions/0267-route-sessions-and-native-layers.md). With an older project, the screenshot can still include the video and controls.
- **Open the road beside the video.** Press G once to open the road window and again to close it. Holding G keeps the window in its new state.
- **HDR as mastered,** on displays that can show it.
- **Turn onto another video at a junction.** Where another video on the device crosses or forks off, round buttons at the lower left show the directions. Use the arrow keys to select a video. At the junction the ride continues in that video.
- **Cancel a quality request.** Press Back while Ridrs checks the available qualities or asks you to choose one. A late reply cannot start a download. Once a download starts, you can leave the page and it will continue. Use Cancel on the download to stop it.
- **Find a running package download again.** If the page reloads in the Mac app while a Scenic package is still downloading, its progress returns. Let the download finish or cancel it from the job list. [How this works](../decisions/0260-native-downloads-after-reload.md).
- **Ride without a download.** Where the downloader can stream (the installed YouTube downloader), Go and Start Ride ride a route without downloading its videos first; Download stays to ride offline. The videos come from the internet into a cache on the device, minutes ahead of the rider, also when the ride starts in the middle of a video. A streamed route needs the internet while riding; the cache keeps to a limit set in the settings.
- **Choose a workout while the videos load.** Go opens the briefing immediately. Press Start Ride once even if a standalone video is still connecting. On a GPX ride the road appears until the video is available. See [ADR 0201](../decisions/0201-background-stream-preparation.md).
- **Start with a buffer.** With the YouTube downloader 0.6.0, the briefing shows the selected resolution and prepares five seconds at the first stretch of each streamed video. The player can lower the resolution on a slow connection and raise it again when the connection stays fast. Buffering and reconnection notices clear when playback recovers.
- **Make available offline.** Use the button in the route details or the download icon in the briefing. Ridrs keeps the current stream quality and fills in missing parts. A complete cache needs no new video download. Wait for **Available offline** before disconnecting. If you keep media on a share, you still need access to that share. Choose device storage for a ride away from the network. The Downloaded filter includes a GPX route once all its videos are saved.
- **Turn round with R.** Where another video on the device runs the same road the other way, R (or the button that says so) turns the ride round onto it, at the same place. A video that rides its own road back, up a pass and down again, turns round onto its own way back.
- **Maximize the map with M.** M (or clicking the mini-map) opens an interactive overview map with the route and every other downloaded video on the device; clicking on the route teleports there, and clicking on another video jumps straight onto it at that spot.

## Why It Is Hard

A video player plays at a rate. A rider does not ride at a rate: they speed up, stop, sprint, and their speed changes with every pedal stroke. Every layer of the usual approach breaks:

- **Driving a `<video>` element by its playback rate fails.** In the first version the rate was rewritten 169 times in 10 s and stepped by 11–25 % at every GPX point. Above the 4× cap the video fell behind, and every seek decodes from the last keyframe, up to 8.3 s back. In the Tauri window that gave about one picture every 2 s ([ADR 0061](../decisions/0061-video-frames-chosen-by-the-render-clock.md)).
- **GPX tracks are jagged.** Linear between two points, the implied camera speed jumps at every point: by up to 754 % on one route with a 1-second track ([ADR 0062](../decisions/0062-smooth-video-time-from-the-gpx-track.md)).
- **Slow riders see few frames.** A rider at 100 W on 6 % behind a car filmed at 40 km/h sees 5 of the video's 30 frames per second ([ADR 0109](../decisions/0109-refined-stretches-beside-a-routes-video.md)).
- **Files are huge, and storage hangs.** One route is a fragmented MP4 of 6.5 GB on a network share. Read packet by packet it took 362 requests of about 14 KB for 6 s of video, and twice in 90 s a read hung for about 5.5 s ([ADR 0143](../decisions/0143-route-video-read-ahead-in-a-worker-and-frames-timed-for-the-display.md)).
- **The browser engine paces itself.** WebKit holds rendering near 60 updates per second even on a 120 Hz display, and near 30 in Low Power Mode. A page can only pick the next refresh, so video frames land on the display unevenly ([ADR 0144](../decisions/0144-route-video-shown-by-a-native-layer-on-the-mac.md)).

## How ridrs Solves It

**1. The distance chooses the frame.** There is no playback rate.
- Each render frame shows the decoded frame for the video time of the *presented distance*: the physics' distance, interpolated for that frame ([presentation](../architecture/presentation.md)).
- WebCodecs decodes on demand. `mp4box.js` reads only the sample table (`moov`); Matroska and WebM are read by their cues ([ADR 0101](../decisions/0101-matroska-and-webm-videos-read-by-their-cues.md)).
- Standing still shows the same frame. Riding faster than the decoder can follow skips to keyframes instead of falling behind.

**2. The video time is smoothed once per route.**
- The track's distance over time is sampled every 0.5 s and convolved with a Gaussian of σ = 4 s. Both ends are extended first, so the speed does not sag there.
- The result is monotone by construction: the video can never run backwards.
- Position, gradient, the recording and the FIT export still come from the raw track. Only the choice of the frame moves.

**3. In-between frames are computed after the download.**
- `planRefinement` finds the stretches where a rider at 100 W would see fewer than 30 frames per second.
- On the Mac, `ridrs-refine`, a small Swift program in the app's bundle, computes them with Apple's frame rate conversion (`VTFrameProcessor`). It writes each stretch as its own H.264 file beside the route ([ADR 0110](../decisions/0110-refining-a-route-after-its-download.md)).
- The package itself never changes; deleting `refine/` loses nothing.
- During a ride, a second frame player takes over inside a stretch. It opens 2 s before the rider gets there.

**4. Read far ahead, off the render thread.**
- One worker per video opens the file, demuxes it and reads ahead in 4 MB blocks, keeping 60 s of video ahead, at most 256 MB.
- A keyframe lookup is read as asked, not in blocks. Read in blocks, one lookup read 3.4 GB in 42 s; read as asked, it reads 3 MB.
- A YouTube download is a fragmented MP4 without a table of its fragments: a lookup deep inside it reads the header of every fragment before it, some seconds on a share. Its fragment index is read once (about a minute for an hour's video on a share), kept in the WebView's IndexedDB and appended to the file as an `mfra` box; from then on a lookup reads the one fragment it needs. The briefing reads it for the chosen route's videos, so the ride starts with its video ([ADR 0161](../decisions/0161-a-fragmented-video-is-opened-by-its-fragment-index.md)).
- The render thread only asks for keyframes and batches of samples.

**5. Frames timed for the moment they are seen.**
- The frame clock adds the lead from the start of the rendering update until the frame is on the display, so a frame's time is when it is seen.
- On the Mac the app lets the web view render at the display's refresh rate.

**6. A native video layer on the Mac** ([ADR 0144](../decisions/0144-route-video-shown-by-a-native-layer-on-the-mac.md)):
- An `AVSampleBufferDisplayLayer` sits *below* the transparent web view. It decodes the samples the worker already demuxed and shows each frame when its timebase reaches the frame's time.
- The video world sends it a **timetable**: the video time and rate at every display time as far as the presented state is known, merged into segments within 2 ms. So the frame times are computed in one place, in TypeScript, and the layer only follows them.
- The HUD and every control stay in the page, above the video. Android, the web and a failing layer use the canvas path.
- The videos along a GPX route use the same layer ([ADR 0158](../decisions/0158-the-route-world-shows-its-videos-by-the-native-layer.md)). The road in 3D lies above it and fades out where the layer shows a video. At a cut to another video the canvas holds the picture while the layer opens the next one.
- Between the videos the road in 3D follows a line smoothed over the GPX: no corners at OSM's nodes, no bobbing on rounded heights, built ahead so no frame stalls ([ADR 0160](../decisions/0160-the-road-view-draws-a-smoothed-line.md)).
- **G** opens a second window of its own with the road in 3D at the rider's distance, beside the video, in the route's terrain where it has one; G again (in either window), its close button or the ride's end closes it. On the Mac only; it follows a timetable of the distance like the native layer ([ADR 0162](../decisions/0162-the-road-in-3d-in-a-window-beside-the-video.md)).
- Where the route has a terrain file (`terrain.pmtiles` beside `route.gpx`, written by video2gpx `route-terrain`) the road runs through the real terrain, its tunnels drawn as tubes with portals and its bridges with railings and piers, its sources credited in a corner; a route of ridrs Scenic brings its terrain along where Scenic has one (its size counted in the route's, its sources in its credits); without one it runs on a plain ([ADR 0163](../decisions/0163-the-road-view-draws-the-terrain-of-a-route.md)).

**7. HDR as mastered.**
- PQ video with BT.2020 is converted in a WebGPU shader on the canvas path ([ADR 0091](../decisions/0091-hdr-video-on-a-webgpu-canvas.md)).
- On the native layer it is shown with EDR, with the mastering display and light levels from the container.
- Refined stretches of an HDR video keep the PQ signal.

**8. Turning onto another video at a junction** ([ADR 0169](../decisions/0169-turning-onto-another-video-at-a-junction.md)):
- Switching the renderer for a video route leaves its junctions and U-turns available. If the route is selected in the briefing, ridrs uses the updated offer when the ride starts. [How saved routes are matched](../decisions/0265-route-identity-and-renderers.md).
- `route-junctions` finds where the downloaded video routes meet, from their tracks alone: a crossing, the fork of a shared road, a video that starts on another. The same road ridden the other way, hairpins included, is no junction; nor is one with less than 1 km left. The junctions are kept beside the routes, with each track's hash, so a start with the same routes finds nothing again.
- From 300 m ahead (or 30 s, whichever comes first), the buttons show the available ways. The current video starts selected, even when it turns. Only the arrows show initially. Move focus or click an arrow to see that route’s name and, for another video, its remaining distance. From 50 m ahead the choice holds. Back keeps the current route. Jump back at least 5 m to approach a junction again ([ADR 0205](../decisions/0205-video-junction-directions.md)). A turn is a change of the route with the metre where the rider joins it: recorded, replayed and continued like any route change.
- A way is offered only once its video can be opened in the middle at once (its fragment index read); the briefing readies them, and the way chosen is opened ahead.
- A video Scenic published only for routes is no way to turn onto: it comes with the GPX route it plays along, and the ride page, the briefing and the ride menu list it nowhere on its own ([ADR 0176](../decisions/0176-videos-published-only-for-routes.md)).
- Measured on 29 routes: 16 ways at 10 places in 3.7 s; at 7 of 10 checked places one frame of each video showed the same crossing.
- Where another video runs the same road the other way, R or the button "Turn round" turns the ride onto it, joined where the rider is ([ADR 0170](../decisions/0170-turning-round-onto-a-video-of-the-same-road.md)). The same index keeps these stretches. A video that rides its own road back for at least 300 m is turned round onto itself, 200 m or more along it ([ADR 0171](../decisions/0171-turning-round-within-the-same-video.md)).

**9. Rendering never drives the ride.** The video is a picture of the presented state (rule 10). A replay redraws it from the same state.

## Measured

| What | Before | After |
|---|---|---|
| Largest jump of the picture's speed across a GPX point (three routes) | 61 %, 754 %, 111 % | 3.4 %, 6.3 %, 3.9 % |
| p95 change of the picture's speed per second | 15–33 % | 2.3–3.0 % |
| Frames shown on time, Amalfi (VP9 PQ-HDR, 1080p60) on a 120 Hz display, mains power | web view paced near 60 Hz | 2918 of 2946 (99 %), native layer |
| Video decoding on the native layer | | 2.7 ms per frame (median), 8–15 % of a core |
| EDR headroom on Amalfi | | 8–10 |
| A share that hangs for 5.5 s | picture freezes | covered while the read-ahead lasts (up to 60 s of video) |

**Low Power Mode caps the gain.** There, and on 60 Hz displays, every path presents at 60 Hz at most, and WebKit renders the page at 30 Hz. The gain of the native layer is small there.

**Every ride measures itself.** Every minute the video world logs:
- render frames per second and their intervals;
- different pictures drawn per second;
- stalls;
- decoder restarts;
- megabytes read ahead.

## Try It

The video world runs in the native app: `pnpm --filter @ridrs/native tauri dev` ([getting started](../guide/getting-started.md#the-native-app)), then pick a route from Scenic on the Ride page.

Without a display, the scenarios run on fixtures with a decoder standing in for WebCodecs. They cover:
- the frame choice;
- the stretches;
- the timetable and the feeding of the native layer;
- the choice between canvas and layer.

## Further

- Architecture: [presentation](../architecture/presentation.md), [world plugins](../architecture/world-plugins.md).
- Format: [the `.ride` package](../formats/ridrs-ride-v1.md), [the Scenic catalogue](../formats/scenic-ride-catalog-v1.md).
- Decisions:
  - [ADR 0061](../decisions/0061-video-frames-chosen-by-the-render-clock.md): frames chosen by the render clock;
  - [ADR 0062](../decisions/0062-smooth-video-time-from-the-gpx-track.md): smooth video time;
  - [ADR 0091](../decisions/0091-hdr-video-on-a-webgpu-canvas.md): HDR;
  - [ADR 0094](../decisions/0094-video-routes-stored-as-ride-packages.md): `.ride` packages;
  - [ADR 0103](../decisions/0103-video-routes-from-ridrs-scenic.md): Scenic;
  - [ADR 0109](../decisions/0109-refined-stretches-beside-a-routes-video.md) and [ADR 0110](../decisions/0110-refining-a-route-after-its-download.md): refined stretches;
  - [ADR 0143](../decisions/0143-route-video-read-ahead-in-a-worker-and-frames-timed-for-the-display.md): read-ahead and frame timing;
  - [ADR 0161](../decisions/0161-a-fragmented-video-is-opened-by-its-fragment-index.md): fragmented videos opened by their fragment index;
  - [ADR 0144](../decisions/0144-route-video-shown-by-a-native-layer-on-the-mac.md): the native layer;
  - [ADR 0158](../decisions/0158-the-route-world-shows-its-videos-by-the-native-layer.md): the native layer for the videos along a GPX route;
  - [ADR 0160](../decisions/0160-the-road-view-draws-a-smoothed-line.md): the smoothed road between them;
  - [ADR 0162](../decisions/0162-the-road-in-3d-in-a-window-beside-the-video.md): the road in a window beside the video.
  - [ADR 0163](../decisions/0163-the-road-view-draws-the-terrain-of-a-route.md): the terrain around it ([format](../formats/ridrs-route-terrain-v1.md)).
  - [ADR 0169](../decisions/0169-turning-onto-another-video-at-a-junction.md): turning onto another video at a junction.
  - [ADR 0170](../decisions/0170-turning-round-onto-a-video-of-the-same-road.md): turning round onto a video of the same road.
  - [ADR 0171](../decisions/0171-turning-round-within-the-same-video.md): turning round within the same video.
  - [ADR 0176](../decisions/0176-videos-published-only-for-routes.md): videos published only for routes.
  - [ADR 0185](../decisions/0185-stream-quality-and-offline-routes.md) covers buffering, format changes and saving a complete route offline.
  - [ADR 0178](../decisions/0178-a-video-streamed-into-a-cache-on-the-device.md): a video streamed into a cache on the device, for riding YouTube routes without downloading them, and DASH videos opened by their segment index (Go and Start Ride stream, Download stays to ride offline; the cache keeps to a limit set in the settings, 20 GB at first).
  - [ADR 0179](../decisions/0179-maximize-the-route-map-with-m.md): maximizing the route map with M and teleporting by map click.
- Tracks for videos that have none: [video2gpx](video2gpx.md).
- Code: `crates/ridrs-media/` (the `ridrs-media://` scheme and its streams), `plugins/ui-world-video/`, `plugins/ui-world-route/`, `packages/road-view/`, `packages/video-playback/`, `plugins/video-refine/`, `plugins/world-video-view-tauri/`, `plugins/world-road-window-tauri/`, `apps/native/road.html`, `packages/ride/`, `apps/native/src-tauri/helpers/`.
