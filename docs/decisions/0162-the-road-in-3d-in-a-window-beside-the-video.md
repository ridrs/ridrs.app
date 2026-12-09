<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0162: The Road in 3D in a Window Beside the Video

Status: proposed on 2026-12-09, on the maintainer's request ("a hotkey that shows a second window with the GPX 3D view beside the video"; an own OS window, chosen over a split view and a picture in picture). Builds on [ADR 0154](0154-a-route-world-that-rides-a-gpx-as-a-road.md), [ADR 0158](0158-the-route-world-shows-its-videos-by-the-native-layer.md) and [ADR 0160](0160-the-road-view-draws-a-smoothed-line.md).

## Context

The route world shows a GPX route's videos where they cover it and the road in 3D between them (ADRs 0155, 0158). Where a video shows, the road is hidden. To compare the road with the video, to see where the line and the film part, and to have the road on a second display, the maintainer wants the road in a window of its own while the video plays, opened with one key.

## Decision

1. **G opens and closes the road window** while a ride is in the route world: the key G (either case) with no modifier, not typed into a field. G again, G in the road window itself, the window's own close button, or the ride's end close it. It is an aid for the rider at the desk, not a control of the ride path (rule 12 needs no controller button for it).
2. **App calls, not ride inputs** (rule 13): the services `world.road-window.open` (the route's title and line, each point latitude, longitude, elevation, and where the route has one the URL of its terrain file, ADR 0163), `world.road-window.timetable` and `world.road-window.close`, and the app state `world.road-window` (key `window`: `unavailable` with a reason, `closed`, `open`). A replay knows nothing of the window. Rendering only reads (rule 10).
3. **The window draws with its own frames from a timetable.** With every physics batch the route world sends the rider's distance on the route over the display's time, as far as the presented state is known (the newest sample plus the presentation's 150 ms), in segments of distance and rate merged within 2 mm, as it sends the video time to the native layer (ADR 0158). Times are ms since the Unix epoch (`performance.timeOrigin + performance.now()`), the clock both windows share. Beyond the timetable's end the window holds the distance there. So the window needs no frame messages and its picture does not jitter with the events' delivery.
4. **`world-road-window-tauri`**, a transport plugin of the native app, provides it with Tauri alone, no Rust: it creates the window `road` (`apps/native/road.html`, a second Vite entry) with `WebviewWindow`, without taking the focus, so G in the main window still reaches the route world. The route and the timetables go to it as Tauri events (`road-window:route`, `road-window:timetable`); it asks for the route once it listens (`road-window:ready`, also after a reload) and for being closed with G (`road-window:close`). The main window's capability adds `core:webview:allow-create-webview-window` and `core:window:allow-close`; the capability `road-window` gives the new window `core:event:default` only. Where no second window can be made (Android), the state turns `unavailable` at the first G. The headless app leaves the plugin out; there G changes nothing.
5. **The window shows what the route world's road view shows** (`@ridrs/road-view`, with the smoothed line of ADR 0160, and the route's terrain with its tunnels and bridges, ADR 0163), at the rider's distance, never a video. The window reads the terrain file itself by byte ranges from the URL the route world read it from, so only the URL crosses between the windows; where it cannot read it, the road runs on the plain.

## Consequences

- The road can be watched beside the video, also on a second display, and the line's place against the film checked by eye.
- The route's line goes to the window once (about 45 000 points for the Ötztaler, some 2 MB of JSON); the timetables are a few segments every 50 ms.
- A window behind another or minimised may get fewer frames from the system; it catches up with the next frame it gets, since it draws from the timetable, not from steps.
- The second window is one more WebGL context and page in the app's process.

## Open

- Whether the window should keep its size and place between rides (the window-state plugin, ADR 0041, keeps the main window's).
- Whether a controller button should open it too.
