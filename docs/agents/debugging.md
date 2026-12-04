<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Debugging the Running Mac App

## The Debug Bridge

`pnpm --filter @ridrs/native tauri dev` also serves a debug bridge (`apps/native/debug-bridge/`). The dev server runs JavaScript in the real WebKit web view and returns what the page logged, as a browser pane does in a browser.

- It exists only in the dev server: no build has it.
- It is off when the dev server is open to the network (`TAURI_DEV_HOST`).
- It needs the token of the run (`node_modules/.cache/ridrs-debug.json`) and no `Origin`.

```bash
pnpm debug:app status                          # the page that is connected
pnpm debug:app eval "return document.title"    # the code is an async function body; or pipe it on stdin
pnpm debug:app logs [since]                    # console lines and uncaught errors, numbered
pnpm debug:app layout [selector]               # geometry judged: cut-off text, overflow, overlap, zero size, targets under 24 px, contrast
pnpm debug:app a11y [selector]                 # roles and names, as a screen reader finds them
pnpm debug:app screenshot [out.png] [width]    # native snapshot of the web view, 800 pt wide by default
```

- The screenshot is the `WKWebView`'s own snapshot (`debug_snapshot` in `apps/native/src-tauri/src/debug_snapshot.rs`, a command of debug builds on the Mac only). It needs no screen recording permission. `screencapture` is the fallback for a whole window, and it needs the permission.
- A drag or a click made with `dispatchEvent` reaches the app's handlers, but it is not what the pointer does. Native input is not part of the bridge.
- The page answers only while its window is visible.

## WebKit's Pitfalls

**Low Power Mode halves the frame rate.** In macOS Low Power Mode, `WKWebView` runs `requestAnimationFrame` at 30 Hz (33 ms, unsteady 32–36 ms) instead of 60 Hz. WebKit has no override. A 30 Hz render clock caps a video at 30 different frames per second and beats against the display at about 1 Hz. The maintainer's MacBook has Low Power Mode on battery. Before judging how smooth a video or an animation is, check `pmset -g batt` and `pmset -g custom`, and measure rAF with `pnpm debug:app eval` (2026-11-29).

**Outlines of composited cards are cut off on screen, but not in the snapshot.** A card with `overflow: hidden` and `border-radius` whose children are composited (`transform`, `will-change`, `backdrop-filter`) loses its outline (the focus or hover ring) on screen. The computed style says `solid`, and the debug snapshot still shows the ring, so neither can confirm such a bug or its fix. What works: draw the ring inside the card (an inset `box-shadow` on its `::after`). `will-change` on the card does not help. Ask the maintainer to look (2026-11-29).
