<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# AGENTS.md

## Licensing

Follow the licensing policy defined in [`LICENSING.md`](LICENSING.md).
Do not introduce or change licenses without maintainer approval.

## Standing Engineering Rules (All Phases)

1. **Test first.** Every use case starts with Cucumber scenarios that fail first. Cucumber is strict; given scenarios are never weakened.
2. **Libraries over utilities.** Generic helpers come from well-maintained, pure-JS, ESM libraries or Node built-ins; own code is reserved for ridrs domain logic. Every library choice has an ADR in `docs/decisions/`.
3. **No speculative implementation.** No events, capabilities, metrics, plugins or manifest fields without a use case in the current phase.
4. **Headless first.** All domain logic runs and is tested without a GUI.
5. **Plugins only talk through contracts.** Events and capabilities; no imports between plugins; the core never knows concrete plugins. Enforced by `dependency-cruiser`.
6. **The manifest is authoritative.** Folder prefixes are naming conventions only.
7. **Determinism.** Simulation code reads time and schedules work only through `ctx.clock`; a turn has one logical time, and tasks run at their planned time, before inputs of the same time. External inputs and results of asynchronous work enter only through the input queue (`ctx.inputs`). Ids come from `ctx.ids`, never from randomness. The same inputs give the same execution and the same states, live and on replay ([time-and-scheduling.md](docs/architecture/time-and-scheduling.md)).
8. **Extend, don't fork.** Each phase builds on the previous one; no parallel implementations.
9. **Every phase ends with a vertical use case** that runs through the real architecture.
10. **Rendering reads, never drives.** Rendering never writes simulation state directly; frame rate never changes physics results except through input timing. A UI plugin may act as a sensor: it delivers world data as an external input through a driver, like a device.
11. **Layers.** Sensors → drivers → interpolation layer (`@ridrs/temporal`, `@ridrs/spatial`) → physics. Physics plugins read input data only through readers; they subscribe to lifecycle events (`activity.*`) only, never to data events.
12. **Keyboard and controller on the ride path.** Everything a rider does once they sit on the trainer is fully usable with the arrow keys, Enter and Back alone (Escape, Backspace, the platform back button, or the controller buttons mapped to them): pairing devices, choosing the bicycle in the garage, the briefing (choosing the route or world and the workout), starting, riding, pausing, continuing an interrupted ride, finishing, the debriefing and saving or uploading. Arrows move the focus, Enter activates, Back leaves the current view. On these screens the focused element is always clearly visible, and no element looks focused or selected unless it is.
    Screens off the ride path, such as creating and editing workouts, editing the training plan and the calendar, importing and exporting files, the athlete profile and its zones, the avatar and the settings, may require a pointer or touch. They keep the standard keyboard behaviour of their controls, but need not be usable by controller alone.
13. **Simulation on the bus, app state beside it.** The event bus carries what a replay or a continued ride needs: rider input that changes the ride, device data, derived events. App state (accounts, catalogs, progress) is state by key (`ctx.state`), app commands are services (`ctx.services`, `ctx.call`); neither is recorded. A value both the app and a ride use enters the ride as an input. Simulation plugins never read state or call services.

## Feature Workflow: One Worktree per Feature

Features are developed in parallel, each in its own Git worktree. The main checkout stays on `main` and is never used for feature work.

1. **Start in a new worktree.** Before the first change to a new feature, create a branch and a worktree next to the repository, not inside it (tools such as `biome check .` and Vitest would otherwise scan it):
   ```bash
   git worktree add -b feat/<name> ../ridrs_app-worktrees/<name> main
   cd ../ridrs_app-worktrees/<name> && pnpm install
   ```
   Use `feat/`, `fix/` or `docs/` as the branch prefix. If you are already in a feature worktree, keep working there.
2. **Stay in it.** Read, edit, build, test and run apps (including `tauri dev`) only inside that worktree. Never change files of the main checkout or of another feature's worktree.
3. **Done means all checks pass.** A feature is complete only when it meets the Standing Engineering Rules and, in its worktree, `pnpm typecheck`, `pnpm lint` and `pnpm test` all pass, with no skipped or weakened scenarios.
4. **Then suggest, don't act.** When the feature is complete, report the check results and suggest committing and merging into `main`. Commit, merge or push only after the maintainer agrees. Before merging, rebase the branch onto the current `main` and run the checks again; merge with a fast-forward:
   ```bash
   git rebase main
   cd <main checkout> && git merge --ff-only feat/<name>
   ```
5. **Clean up after the merge.** Remove the worktree and the branch: `git worktree remove ../ridrs_app-worktrees/<name>` and `git branch -d feat/<name>`.

## Debugging the Running Mac App

`pnpm --filter @ridrs/native tauri dev` also serves a debug bridge (`apps/native/debug-bridge/`): the dev server runs JavaScript in the real WebKit web view and returns what the page logged, as a browser pane does in a browser. It is only in the dev server (no build has it), off when the dev server is open to the network (`TAURI_DEV_HOST`), and needs the token of the run (`node_modules/.cache/ridrs-debug.json`) and no `Origin`.

```bash
pnpm debug:app status                          # the page that is connected
pnpm debug:app eval "return document.title"    # the code is an async function body; or pipe it on stdin
pnpm debug:app logs [since]                    # console lines and uncaught errors, numbered
pnpm debug:app layout [selector]               # geometry judged: cut-off text, overflow, overlap, zero size, targets under 24 px, contrast
pnpm debug:app a11y [selector]                 # roles and names, as a screen reader finds them
pnpm debug:app screenshot [out.png] [width]    # native snapshot of the web view, 800 pt wide by default
```

The screenshot is the `WKWebView`'s own snapshot (`debug_snapshot` in `apps/native/src-tauri/src/debug_snapshot.rs`, a command of debug builds on the Mac only): it needs no screen recording permission. A drag or a click made with `dispatchEvent` reaches the app's handlers but is not what the pointer does; native input is not part of the bridge. (`screencapture` is the fallback for a whole window, and needs the permission.)

## Building and Installing the Apps

How to build the release companion and install and launch it on an Android phone over `adb`, including the local environment pitfalls (no `cargo` on the `PATH`, OpenJ9 JDK, signing): [README, "Release companion on an Android phone"](README.md#release-companion-on-an-android-phone).

The native app on the Mac runs only from the repository root with `pnpm --filter @ridrs/native tauri dev`, in the maintainer's terminal (an agent cannot start it, see below): it shows up as `ridrs-native`, with the current code and hot reload. Never open a bundled `ridrs.app` (`apps/native/src-tauri/target/{debug,release}/bundle/macos/`, also found by Spotlight and `open -a ridrs`): it holds the code of its last `tauri build`. Changes to the UI and TypeScript reach a running `tauri dev` by themselves; Rust changes rebuild and restart it.

## Bluetooth Permission: Agents Do Not Start the Mac App

macOS asks the *responsible process* for Bluetooth permission: for a command an agent runs, that is the agent's app (Claude, an IDE), not a terminal. It has no `NSBluetoothAlwaysUsageDescription`, so macOS kills `ridrs-native` as soon as it touches Bluetooth (`__TCC_CRASHING_DUE_TO_PRIVACY_VIOLATION__` in `~/Library/Logs/DiagnosticReports/ridrs-native-*.ips`). The agent's own terminal panel is the same. No workaround is known that keeps the app's real Bluetooth.

- **The maintainer starts the app.** An agent asks the maintainer to run `pnpm --filter @ridrs/native tauri dev` in their own terminal (Terminal.app, iTerm) from the worktree, then works against it with `pnpm debug:app` (it needs no Bluetooth). Before asking, check whether it already runs, and from which worktree: `ps -eo pid,command | grep "tauri dev"` and the path of its `vite`.
- **Tests need no Bluetooth.** No scenario loads `transport-ble-noble` without disabling it, and `RIDRS_BLE_NOBLE_FAIL_LOAD=1` keeps noble from starting at all (ADR 0009). A test run that an agent's shell sees end with exit code 137 and no output was killed (`SIGKILL`), most often for memory, not for Bluetooth. To find the scenario, run the profile with `--format message:<file>.ndjson` and read the last `testCaseStarted`; then run that scenario alone with `--name` and watch its memory (`ps -o rss= -p <pid>`). An `<img>` in a `@ui` scenario's DOM (happy-dom) once ran to 4.5 GB this way: a purely decorative picture is a CSS background.
- **Never stop processes by name** (`pkill -f cucumber-js`, `pkill -f vitest`): other agents run tests in their own worktrees on the same machine. Stop your own background task by its id.
