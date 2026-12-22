<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Architecture Decision Records

Every decision that shapes ridrs, with its context, the decision and its consequences. A new ADR takes the next number not used on any branch ([recipes](../agents/recipes.md)), and is added to this index in the same commit ([documentation rules](../agents/documentation.md)); a unit test fails when an ADR is missing here.

**Status** is what the ADR itself says: *proposed* (written, waiting for the maintainer), *accepted*, *implemented*, *findings* (a study, nothing built), or a later ADR that supersedes it. An ADR without a status line shows —; most of them are from the phases, before ADRs carried one.

**Numbers used twice:** 0052, 0053, 0054, 0055, 0056, 0057, 0088, 0098. These ADRs keep their numbers, because code comments, commit messages and other pages cite them; tell them apart by their title. No number is used twice again ([ADR 0145](0145-documentation-for-developers-and-for-agents.md)).

How the decisions fit together, phase by phase and workstream by workstream: [how ridrs grew](../history.md).

| ADR | Decision | Status |
|---|---|---|
| 0001 | [Monorepo Workspace and TypeScript Execution (`pnpm` & `tsx`)](0001-workspace-and-runtime-tsx-pnpm.md) | — |
| 0002 | [Acceptance and Unit Testing (`@cucumber/cucumber`, `vitest`, `execa`)](0002-testing-cucumber-vitest-execa.md) | — |
| 0003 | [Event Dispatch and Streams (`rxjs`)](0003-event-bus-rxjs.md) | — |
| 0004 | [Schema and Version Validation (`zod` v4 & `semver`)](0004-validation-zod-and-semver.md) | — |
| 0005 | [Capability Dependency Resolution (`dependency-graph`)](0005-dependency-graph.md) | — |
| 0006 | [Plugin File Discovery (`tinyglobby`)](0006-file-discovery-tinyglobby.md) | — |
| 0007 | [Structured Logging (`pino`)](0007-logging-pino.md) | — |
| 0008 | [Linting, Formatting, and Architecture Boundaries (`@biomejs/biome` & `dependency-cruiser`)](0008-quality-biome-and-dependency-cruiser.md) | — |
| 0009 | [Real Bluetooth LE (`@abandonware/noble`)](0009-ble-noble-optional-native.md) | — |
| 0010 | [Reconnect Backoff (`p-retry`)](0010-reconnect-p-retry.md) | — |
| 0011 | [Controllable Time in Tests (`@sinonjs/fake-timers`)](0011-fake-timers-sinon.md) | — |
| 0012 | [FTMS Indoor Bike Data Parsing (`DataView`)](0012-ftms-parser-dataview.md) | — |
| 0013 | [Native App on Tauri 2 with an In-Process Core](0013-native-app-tauri.md) | — |
| 0014 | [React for UI Plugin Clients](0014-ui-react.md) | — |
| 0015 | [UI Scenarios in a Headless DOM (happy-dom)](0015-ui-tests-happy-dom.md) | — |
| 0016 | [Bundled Plugin Discovery with Vite `import.meta.glob`](0016-bundled-plugins-vite.md) | — |
| 0017 | [Simulated Tauri Bridge on `@tauri-apps/api/mocks`](0017-simulated-tauri-bridge.md) | — |
| 0018 | [Companion App on Tauri 2 Mobile (Phase 3b, B1)](0018-companion-app-tauri-mobile.md) | — |
| 0019 | [Bridge Network on `tokio-tungstenite`, `mdns-sd` and `if-addrs` (Phase 3b, O1/O3)](0019-bridge-network-tokio-tungstenite-mdns-sd.md) | — |
| 0020 | [Bridge Scenarios on a Simulated Network](0020-simulated-bridge-network.md) | — |
| 0021 | [QR Pairing with `uqr` and `tauri-plugin-barcode-scanner`](0021-qr-pairing-uqr-barcode-scanner.md) | — |
| 0022 | [Median and Least-Squares Slope (`simple-statistics`)](0022-statistics-simple-statistics.md) | — |
| 0023 | [Temporal Model and Defaults](0023-temporal-model-and-defaults.md) | — |
| 0024 | [Late Measurements Are Rejected](0024-late-measurements-rejected.md) | — |
| 0025 | [Shared Device and Metric Packages](0025-shared-device-and-metric-packages.md) | — |
| 0026 | [Physics Model and Fixed Step](0026-physics-model-and-fixed-step.md) | — |
| 0027 | [Road Gradient and Environment](0027-road-gradient-and-environment.md) | — |
| 0028 | [Presentation and Render Clock](0028-presentation-and-render-clock.md) | — |
| 0029 | [Recording Format "ridrs recording v1" (JSON Lines + gzip)](0029-recording-format-ridrs-v1.md) | — |
| 0030 | [Host Observation Behind a Manifest Permission](0030-host-observation-permission.md) | — |
| 0031 | [Files as the Capability `storage.app-files`](0031-app-files-storage-capability.md) | — |
| 0032 | [Replay on a Virtual Clock (`@sinonjs/fake-timers` at Runtime)](0032-replay-virtual-clock.md) | superseded by [0039](0039-deterministic-time-and-scheduling.md) |
| 0033 | [First Difference with `microdiff`](0033-replay-diff-microdiff.md) | — |
| 0034 | [Own FIT Encoder; the Official Garmin FIT SDK Only Validates](0034-fit-own-encoder-sdk-validation-only.md) | — |
| 0035 | [gzip with Web Compression Streams](0035-gzip-web-compression-streams.md) | — |
| 0036 | [Configuration Snapshot as the Capability `config.snapshot`](0036-config-snapshot-capability.md) | — |
| 0037 | [The App Data Directory with `env-paths`](0037-app-data-directory-env-paths.md) | — |
| 0038 | [Files in the Native App with `@tauri-apps/plugin-fs`](0038-tauri-plugin-fs.md) | — |
| 0039 | [Deterministic Time and Scheduling](0039-deterministic-time-and-scheduling.md) | — |
| 0040 | [Zwift Ride Packets with the Protobuf Wire Reader (`@bufbuild/protobuf`)](0040-zwift-ride-protobuf-wire-bufbuild.md) | — |
| 0041 | [Window Size and Position with `tauri-plugin-window-state`](0041-window-state-tauri-plugin.md) | — |
| 0042 | [Direct and Companion Links at Once, Chosen in the Peripheral Link](0042-device-links-in-the-peripheral-link.md) | partly superseded by [0046](0046-one-link-per-device-and-signal-strength.md) |
| 0043 | [The Terrain Ahead by Event (`world.terrain-preview`)](0043-terrain-preview-by-event.md) | partly superseded by [0044](0044-ui-landscape-as-world-sensor-and-spatial-layer.md) |
| 0044 | [The UI Landscape as World Sensor, `@ridrs/spatial`, and Data Never by Event into the Physics](0044-ui-landscape-as-world-sensor-and-spatial-layer.md) | accepted |
| 0045 | [Arrow-Key Navigation with `tabbable`](0045-keyboard-navigation-tabbable.md) | — |
| 0046 | [One Link per Device, Chosen by the Rider; Signal Strength of the Devices Found](0046-one-link-per-device-and-signal-strength.md) | — |
| 0047 | [Icons from Lucide, Kept as SVG Assets](0047-icons-from-lucide-as-assets.md) | — |
| 0048 | [Connecting intervals.icu: OAuth with PKCE, and the Training Plan by Event](0048-intervals-icu-connection-and-training-plan.md) | accepted |
| 0049 | [HTTP and Loopback Sign-in in the Native App](0049-http-and-loopback-sign-in-in-the-native-app.md) | implemented |
| 0050 | [Secrets in the OS Keychain](0050-secrets-in-the-os-keychain.md) | implemented; superseded on the desktop by [0053](0053-secrets-in-an-encrypted-app-file.md) |
| 0051 | [The Same Device over Both Links, by Name and Advertising Data](0051-same-device-over-both-links-by-advertising-data.md) | accepted |
| 0052 ★ | [BLE Write With Response, Read and Indications in Every Central (Bridge Protocol 1.3)](0052-ble-write-with-response-read-and-indications.md) | — |
| 0052 ★ | [Persistence Domains and the Persistence Plan](0052-persistence-domains-and-plan.md) | accepted |
| 0053 ★ | [Optional Capabilities (`optionalRequires`)](0053-optional-capabilities.md) | — |
| 0053 ★ | [Secrets in an Encrypted App File](0053-secrets-in-an-encrypted-app-file.md) | accepted |
| 0054 ★ | [Plugin Settings Documents; the Remembered Device per Kind](0054-plugin-settings-and-remembered-devices.md) | accepted |
| 0054 ★ | [The Trainer Load, Without and With the Virtual Gear](0054-trainer-load-and-virtual-gear-formula.md) | — |
| 0055 ★ | [The Recording Is the Session Journal; Durability](0055-the-recording-is-the-session-journal.md) | implemented |
| 0055 ★ | [Virtual Gears as a Temporal Series That Never Goes Stale](0055-virtual-gears-and-never-stale-series.md) | — |
| 0056 ★ | [FTMS Trainer Control: Modes, Choice, Rate, Clamping, Finish, Replay](0056-ftms-trainer-control.md) | — |
| 0056 ★ | [Pause and Resume a Ride](0056-pause-and-resume-a-ride.md) | implemented |
| 0057 ★ | [Continuing an Interrupted Ride](0057-continuing-an-interrupted-ride.md) | accepted |
| 0057 ★ | [Trainer-Side Virtual Shifting: Findings, Not Implemented](0057-trainer-side-virtual-shifting-findings.md) | findings |
| 0058 | [The Main Screen's Layout by Configuration](0058-main-screen-layout-by-configuration.md) | accepted |
| 0059 | [The App's Areas as a Clickable Preview; User Settings for UI Clients](0059-app-areas-as-a-clickable-preview.md) | accepted |
| 0060 | [The Equipment Garage and the Bicycle Frozen for a Ride](0060-equipment-garage-and-the-frozen-bicycle.md) | accepted |
| 0061 | [Video Frames Chosen by the Render Clock, Decoded with WebCodecs and mp4box.js](0061-video-frames-chosen-by-the-render-clock.md) | — |
| 0062 | [Smooth Video Time from the GPX Track](0062-smooth-video-time-from-the-gpx-track.md) | — |
| 0063 | [A Plausible GPX Track Before the Video Time](0063-plausible-gpx-track-before-the-video-time.md) | — |
| 0064 | [Ride Debriefing and Activity Upload](0064-ride-debriefing-and-activity-upload.md) | — |
| 0065 | [ZIP Entries by HTTP Range with zip.js](0065-zip-entries-by-http-range-zip-js.md) | proposed |
| 0066 | [Incyclist Control Files with fast-xml-parser and entities](0066-incyclist-control-files-fast-xml-parser.md) | proposed |
| 0067 | [Media, Downloads and Archives in the Native App](0067-native-media-downloads-and-archives.md) | proposed |
| 0068 | [App State and Services Beside the Simulation Bus](0068-app-state-and-services-beside-the-bus.md) | accepted |
| 0069 | [Recording, Devices and the BLE Bridge Beside the Bus](0069-recording-devices-and-bridge-beside-the-bus.md) | accepted |
| 0070 | [Climb Categories for Catalog Routes, and a Profile Picture from the Tool](0070-climb-categories-and-profile-picture.md) | — |
| 0071 | [Global Screens in a Dialog over the Page](0071-global-screens-in-a-dialog-over-the-page.md) | accepted |
| 0072 | [The User Interface in English and German](0072-user-interface-in-english-and-german.md) | proposed |
| 0073 | [About and Licenses in the Settings](0073-about-and-licenses-in-the-settings.md) | proposed |
| 0074 | [The Kinetic Look](0074-the-kinetic-look.md) | proposed |
| 0075 | [Data Sources for the Athlete Profile and the Training Plan](0075-data-sources-for-the-athlete-profile-and-the-training-plan.md) | accepted |
| 0076 | [Done Workouts from Every Provider](0076-done-workouts-from-every-provider.md) | accepted |
| 0077 | [A Native Snapshot for the Debug Bridge](0077-native-snapshot-for-the-debug-bridge.md) | accepted |
| 0078 | [Drafts for External Data Sources and Request Budget](0078-drafts-for-external-data-sources-and-request-budget.md) | proposed |
| 0079 | [Relay and Mailbox Client](0079-relay-and-mailbox-client.md) | proposed |
| 0080 | [Keyboard and Controller on the Ride Path; Pointer Allowed on the Workbench](0080-ride-path-and-workbench.md) | accepted |
| 0081 | [One Canonical Workout Format Without Loss (`ridrs-workout` v1, Model v2)](0081-canonical-workout-format.md) | accepted |
| 0082 | [Power and Heart Rate Zones in the Athlete Profile](0082-zones-in-the-athlete-profile.md) | accepted |
| 0083 | [UI Capabilities With Typed Input (`ctx.render`)](0083-ui-capabilities-with-typed-input.md) | accepted |
| 0084 | [Own FIT Decoder; FIT Workouts in `@ridrs/fit`](0084-own-fit-decoder.md) | accepted |
| 0085 | [Open and Save Dialogs in the Native App With `tauri-plugin-dialog`](0085-file-dialog-tauri-plugin-dialog.md) | accepted |
| 0086 | [The Built-In Workout Catalogue: Sources, Licence and Conversion](0086-built-in-workout-catalogue.md) | accepted |
| 0087 | [Planned Workouts Go to intervals.icu With Their Content](0087-calendar-sync-with-content-intervals-icu.md) | accepted |
| 0088 ★ | [The Months of the Large Calendar](0088-the-months-of-the-large-calendar.md) | proposed |
| 0088 ★ | [The Workout Player Derives the Target Power](0088-workout-player-derives-the-target-power.md) | accepted |
| 0089 | [A Device Made of Several Parts; the Zwift Ride Pair as One Device](0089-a-device-made-of-several-parts.md) | accepted |
| 0090 | [Own Video Packages, Picked in Rust and Offered by a Local Source](0090-own-video-packages-picked-in-rust.md) | proposed |
| 0091 | [HDR Video Routes on a WebGPU Canvas, Converted by the Video World](0091-hdr-video-on-a-webgpu-canvas.md) | proposed |
| 0092 | [Device Kinds with Levels, Several Kinds per Device, the Companion as a Device](0092-device-setup-kinds-and-roles.md) | proposed |
| 0093 | [Files Dropped onto the Window, Read in Rust from the Drag Pasteboard](0093-files-dropped-onto-the-window.md) | proposed |
| 0094 | [Video Routes Stored as `.ride` Packages, Played from the ZIP](0094-video-routes-stored-as-ride-packages.md) | proposed |
| 0095 | [Video Packages without Their Video](0095-video-packages-without-video.md) | proposed |
| 0096 | [The Next Ride and the Recycle Bin in the Main Menu](0096-next-ride-and-recycle-bin-in-the-menu.md) | accepted |
| 0097 | [The Route Map with MapLibre GL and OpenFreeMap Tiles](0097-route-map-maplibre-and-openfreemap.md) | accepted |
| 0098 ★ | [Controller Buttons as Keys, with Bindings in the Settings](0098-controller-buttons-as-keys.md) | accepted |
| 0098 ★ | [The Debriefing in a Dialog over the Ride](0098-debriefing-in-a-dialog-over-the-ride.md) | accepted |
| 0099 | [The Gauges Glow in HDR on a WebGPU Canvas](0099-hdr-gauges-on-a-webgpu-canvas.md) | proposed |
| 0101 | [Matroska and WebM Videos Read by Their Cues, with mediabunny](0101-matroska-and-webm-videos-read-by-their-cues.md) | — |
| 0102 | [Screenshots of a Ride](0102-screenshots-of-a-ride.md) | proposed |
| 0103 | [Video Routes from ridrs Scenic](0103-video-routes-from-ridrs-scenic.md) | proposed |
| 0104 | [Web Versions of Scenic's Ride Pictures with Jimp](0104-scenic-ride-pictures-resized-with-jimp.md) | proposed |
| 0105 | [A Downloader for Each Kind of Download](0105-a-downloader-for-each-kind-of-download.md) | accepted |
| 0106 | [Plugins the Rider Switches, Installs and Removes](0106-plugins-the-rider-switches-installs-and-removes.md) | accepted |
| 0107 | [2D Spatial Navigation, Automatic Input Modality, Unified Highlight and Fullscreen Cursor Auto-Hide](0107-spatial-navigation-modality-and-fullscreen-cursor.md) | — |
| 0108 | [Activity Menu over the Ride and Two-Step Finish](0108-activity-menu-over-the-ride.md) | accepted |
| 0109 | [Refined Stretches beside a Route's Video](0109-refined-stretches-beside-a-routes-video.md) | proposed |
| 0110 | [Refining a Route after Its Download](0110-refining-a-route-after-its-download.md) | proposed |
| 0111 | [A Ride's Summary in Its File Name](0111-a-rides-summary-in-its-file-name.md) | proposed |
| 0112 | [Programs That Outlive a Reload](0112-programs-that-outlive-a-reload.md) | proposed |
| 0113 | [The Workout Halts While the Rider Cannot Hold Its Target](0113-the-workout-halts-while-the-rider-cannot-hold-its-target.md) | proposed |
| 0114 | [Background Jobs](0114-background-jobs.md) | proposed |
| 0115 | [Tabata Steps with Songs](0115-tabata-steps-with-songs.md) | proposed |
| 0116 | [Strava Integration, Per-Field Profile Writability, and Multi-Target Ride Uploads](0116-strava-integration-and-upload-targets.md) | accepted |
| 0117 | [The Devices Used Last per Kind](0117-the-devices-used-last-per-kind.md) | accepted |
| 0118 | [Removing the Events Area, Hiding Cards on Today, and the Plan and Suggestion Placeholders](0118-removing-events-hidden-cards-and-plan-placeholders.md) | accepted |
| 0119 | [Workout Downloads on the Website, Bundled with esbuild](0119-workout-downloads-on-the-website-with-esbuild.md) | accepted |
| 0120 | [One Menu Across the Top, and Ride as the Main Screen](0120-one-menu-across-the-top-and-ride-as-the-main-screen.md) | accepted |
| 0121 | [Removing Map, Pacers and Groups, the Weekly Goal, Achievements, and Account and Subscription](0121-removing-map-pacers-groups-weekly-goal-achievements-and-account.md) | accepted |
| 0122 | [A Picture Behind the Greeting, and No Devices Tile](0122-a-picture-behind-the-greeting.md) | accepted |
| 0123 | [The Next Ride as a Tile, Filled by the Plan](0123-the-next-ride-as-a-tile-filled-by-the-plan.md) | accepted |
| 0124 | [A Render Delay of 150 ms](0124-a-render-delay-of-150-ms.md) | proposed |
| 0125 | [Removing the Free Ride and Ride Again Tiles; Two Diagonal Bands behind the Ride Page](0125-removing-the-free-ride-and-ride-again-tiles.md) | accepted |
| 0126 | [The Garage as a Studio](0126-the-garage-as-a-studio.md) | proposed |
| 0127 | [A Drivetrain Editor Inside the Garage](0127-a-drivetrain-editor-inside-the-garage.md) | accepted |
| 0128 | [Choosing the Drivetrain](0128-choosing-the-drivetrain.md) | accepted |
| 0129 | [The Next Ride Open to the Right](0129-the-next-ride-open-to-the-right.md) | proposed |
| 0130 | [The Briefing as a Dialog](0130-the-briefing-as-a-dialog.md) | proposed |
| 0131 | [A Place for Downloaded Media](0131-a-place-for-downloaded-media.md) | proposed |
| 0132 | [The Me Page as a Performance Profile](0132-the-me-page-as-a-performance-profile.md) | accepted |
| 0133 | [Climbs, Summit Names and AI Pictures for Scenic Routes](0133-climbs-summit-names-and-ai-pictures-for-scenic-routes.md) | proposed |
| 0134 | [Trainer-Side Virtual Shifting over the Zwift Protocol, as a Second Mode](0134-trainer-side-virtual-shifting-over-the-zwift-protocol.md) | implemented |
| 0135 | [The Virtual Freewheel, and Why These Parameters](0135-virtual-freewheel-and-its-parameters.md) | implemented |
| 0136 | [Pedalling on Descents, and an Inertia Compensation (an Experimental Option, Off by Default, Trainer Shifting Only)](0136-inertia-compensation-for-descents.md) | implemented |
| 0137 | [A Catch-Up Assist after an Upshift (an Experimental Option, Off by Default, Trainer Shifting Only)](0137-catch-up-assist-after-an-upshift.md) | implemented |
| 0138 | [Gear Suitability in the Drivetrain Editor](0138-gear-suitability-in-the-drivetrain-editor.md) | proposed |
| 0140 | [The Data Source in the Me Header, Connections in the Settings](0140-the-data-source-in-the-me-header-and-connections-in-the-settings.md) | proposed |
| 0141 | [The Me Page Edited in Place, Saved from a Sticky Bar](0141-the-me-page-edited-in-place.md) | proposed |
| 0142 | [Zone Models, One Zone Scale, and the Editors of Me](0142-zone-models-and-the-me-editors.md) | proposed |
| 0143 | [A Route's Video Read Far Ahead in a Worker, and Frames Timed for the Display](0143-route-video-read-ahead-in-a-worker-and-frames-timed-for-the-display.md) | accepted |
| 0144 | [A Route's Video Shown by a Native Layer on the Mac](0144-route-video-shown-by-a-native-layer-on-the-mac.md) | accepted |
| 0145 | [Documentation for Developers and for Agents](0145-documentation-for-developers-and-for-agents.md) | proposed |
| 0146 | [Documentation Link Check (`remark-cli` & `remark-validate-links`)](0146-documentation-link-check-remark.md) | proposed |
| 0147 | [The Ride Menu as a Live Dashboard over a Ride That Goes On](0147-the-ride-menu-as-a-live-dashboard.md) | accepted |
| 0149 | [The Ride's Speed Always Comes from the Physics, Not from the Trainer's Wheel](0149-the-ride-speed-always-from-the-physics.md) | accepted |
| 0150 | [The Settings in One Size, with a Side Menu and a Data Matrix](0150-settings-in-one-size-with-a-side-menu-and-a-data-matrix.md) | proposed |
| 0151 | [The Workout Editor as a Step Tree with an Inspector](0151-workout-editor-tree-and-inspector.md) | proposed |
| 0152 | [One Value per UI Role, from the Shared Controls](0152-one-value-per-ui-role-from-the-shared-controls.md) | proposed |
| 0153 | [Scenic Routes Ridden by Their GPX, Listed Beside the Videos](0153-scenic-routes-ridden-by-their-gpx-in-the-list.md) | proposed |
| 0154 | [A Route World That Rides a GPX as a Road in 3D](0154-a-route-world-that-rides-a-gpx-as-a-road.md) | proposed |
| 0155 | [Videos Play Along a GPX Route, the Road Between Them](0155-videos-play-along-a-gpx-route.md) | proposed |
| 0156 | [Compact Ride Debriefing with Title Editing, Per-Ride Upload Choices, Screenshots and Peak Efforts](0156-compact-ride-debriefing-dialog.md) | proposed |
| 0157 | [A Video That Jumps Leaves the Jump to the Road](0157-a-video-that-jumps-leaves-the-jump-to-the-road.md) | proposed |
| 0158 | [The Route World Shows Its Videos by the Native Layer](0158-the-route-world-shows-its-videos-by-the-native-layer.md) | proposed |
| 0159 | [The Missing Videos of a Route Are Loaded on Request](0159-the-missing-videos-of-a-route-are-loaded-on-request.md) | accepted |
| 0160 | [The Road View Draws a Smoothed Line, Built Ahead on the Route's Grid](0160-the-road-view-draws-a-smoothed-line.md) | proposed |
| 0161 | [A Fragmented Video Is Opened by Its Fragment Index](0161-a-fragmented-video-is-opened-by-its-fragment-index.md) | proposed |
| 0162 | [The Road in 3D in a Window Beside the Video](0162-the-road-in-3d-in-a-window-beside-the-video.md) | proposed |
| 0163 | [The Road View Draws the Terrain of a Route](0163-the-road-view-draws-the-terrain-of-a-route.md) | proposed |
| 0164 | [Teleport the Ride from the Route Profile](0164-teleport-the-ride-from-the-route-profile.md) | proposed |
| 0165 | [The Road View Seen Through a Video's Lens](0165-the-road-view-seen-through-a-videos-lens.md) | proposed |
| 0166 | [Godot Draws the Route's Scenery Under the Page](0166-godot-draws-the-route-scenery-under-the-page.md) | proposed |
| 0167 | [Godot Lights the Route's Scenery](0167-godot-lights-the-route-scenery.md) | proposed |
| 0168 | [The World Along a Route, Built from Data](0168-the-world-along-a-route-built-from-data.md) | withdrawn |
| 0169 | [Turning onto Another Video at a Junction](0169-turning-onto-another-video-at-a-junction.md) | proposed |
| 0170 | [Turning Round onto a Video of the Same Road](0170-turning-round-onto-a-video-of-the-same-road.md) | proposed |
| 0171 | [Turning Round within the Same Video](0171-turning-round-within-the-same-video.md) | proposed |
| 0172 | [FTP Ramp Test and New-FTP Detection](0172-ftp-ramp-test-and-new-ftp-detection.md) | proposed |
| 0173 | [A Workout That Is a Test](0173-a-workout-that-is-a-test.md) | proposed |
| 0174 | [Workout Templates with a Chosen Duration](0174-workout-templates-with-a-chosen-duration.md) | proposed |
| 0175 | [S Skips the Workout Step](0175-s-skips-the-workout-step.md) | proposed |
| 0176 | [Videos Published Only for Routes](0176-videos-published-only-for-routes.md) | proposed |
| 0177 | [Settings in the Studio](0177-settings-in-the-studio.md) | proposed |
| 0178 | [A Video Streamed into a Cache on the Device](0178-a-video-streamed-into-a-cache-on-the-device.md) | proposed |
| 0179 | [Maximize the Route Map with M](0179-maximize-the-route-map-with-m.md) | proposed |
| 0180 | [Guidance below the ride facts](0180-ride-guidance.md) | proposed |
| 0181 | [Workout step trail and row tint](0181-workout-step-trail.md) | proposed |
| 0182 | [Follow the presented ride on the route map](0182-route-widget-motion.md) | proposed |
| 0183 | [Configurable ride HUD](0183-configurable-ride-hud.md) | proposed |
| 0184 | [The newest trainer command wins, and a stalled write reconnects](0184-newest-trainer-command-wins-and-reconnect-on-a-stalled-write.md) | proposed |
| 0185 | [Stream quality and offline routes](0185-stream-quality-and-offline-routes.md) | proposed |
| 0186 | [Edit the HUD in place](0186-edit-the-hud-in-place.md) | proposed |
| 0187 | [Compare GPX elevations by position in Video2GPX](0187-video2gpx-reference-elevation.md) | proposed |
| 0188 | [Estimate the two approaches to a short bridge separately](0188-video2gpx-bridge-grades.md) | proposed |
| 0189 | [Adapt Video2GPX elevation weights on steep banks](0189-video2gpx-adaptive-elevation.md) | proposed |
| 0190 | [Use local 3D road axes in Video2GPX](0190-video2gpx-road-axes.md) | proposed |
| 0191 | [Verify road elevations with connected paths, LiDAR and video](0191-video2gpx-elevation-evidence.md) | proposed |
| 0192 | [Resolve disputed elevations on the shared route grid](0192-video2gpx-elevation-decisions.md) | proposed |
| 0193 | [Preview grade-based elevation decisions](0193-preview-grade-based-elevation-decisions.md) | proposed |
| 0194 | [Review elevation decisions by confidence](0194-review-elevation-by-route.md) | proposed |
| 0195 | [Check grades on official 3D road axes](0195-video2gpx-axis-grades.md) | proposed |
| 0196 | [Preview the HUD around the settings dialog](0196-full-window-hud-preview.md) | proposed |
| 0197 | [Check unresolved road grades with LiDAR cross sections](0197-video2gpx-cross-sections.md) | proposed |
| 0198 | [Keep the settings frame when editing the HUD](0198-hud-settings-frame.md) | proposed |
| 0199 | [A daily landscape on Ride](0199-daily-ride-landscape.md) | proposed |
| 0200 | [Trainer connection in the briefing footer](0200-briefing-footer.md) | proposed |
| 0201 | [Open the briefing while streams connect](0201-background-stream-preparation.md) | proposed |
| 0202 | [FTP and cadence in the HUD](0202-ftp-and-cadence-in-the-hud.md) | proposed |
| 0203 | [Edit the HUD in the settings tab panel](0203-hud-settings-panel.md) | proposed |
| 0204 | [Search the live catalogues by training time](0204-search-by-training-time.md) | proposed |
| 0205 | [Directions and controls at video junctions](0205-video-junction-directions.md) | proposed |
| 0206 | [Keep empty positions in the top centre HUD](0206-empty-hud-positions.md) | proposed |
| 0207 | [The wide Ride greeting and Next Ride panel](0207-wide-ride-greeting.md) | proposed |
| 0226 | [A continuous road beside the video clock](0226-video2gpx-continuous-road.md) | proposed |
| 0231 | [The 3D landscape of a video2gpx route](0231-video2gpx-landscape.md) | proposed |
| 0232 | [Show the video2gpx landscape in a Godot preview](0232-video2gpx-landscape-preview.md) | proposed |
| 0233 | [Use a refined camera path for landscape playback and GPX export](0233-video2gpx-camera-path.md) | proposed |
| 0234 | [Fit the Video2GPX camera from the project video](0234-video2gpx-automatic-camera.md) | proposed |
| 0234 | [Fit the Video2GPX camera from the project video](0234-video2gpx-automatic-camera.md) | superseded by [0236](0236-video2gpx-visual-odometry.md) |
| 0235 | [Localise individual source frames between F5 anchors](0235-video2gpx-frame-poses.md) | partly superseded by [0236](0236-video2gpx-visual-odometry.md) |
| 0235 | [Localise individual source frames between F5 anchors](0235-video2gpx-frame-poses.md) | proposed |
| 0236 | [Reconstruct the camera from image tracks and the matched road](0236-video2gpx-visual-odometry.md) | proposed |
| 0237 | [Inspect time-indexed reconstruction meshes in Video2GPX](0237-video2gpx-hybrid.md) | proposed |
| 0237 | [Inspect time-indexed reconstruction meshes in Video2GPX](0237-video2gpx-hybrid.md) | superseded |
| 0238 | [Share training search across the three entry points](0238-shared-training-search.md) | proposed |
| 0239 | [Choose inclusive ranges in the global training search](0239-training-search-ranges.md) | proposed |
| 0240 | [Identify the search catalogue and compare workout intensity](0240-search-preview-intensity.md) | proposed |
| 0241 | [Search within Ride and Training](0241-inline-catalogue-search.md) | proposed |
| 0242 | [Read past rides from the calendar on demand](0242-calendar-ride-analysis.md) | proposed |
| 0243 | [Preview nearby OSM roads on LiDAR terraces](0243-video2gpx-streets.md) | proposed |
| 0244 | [Preview a continuous road and terrain fusion in Video2GPX](0244-video2gpx-fusion.md) | proposed |
| 0244 | [Preview a continuous road and terrain fusion in Video2GPX](0244-video2gpx-fusion.md) | superseded |
| 0245 | [Join the Video2GPX coastline to the terrain in the preview](0245-video2gpx-coast.md) | proposed |
| 0247 | [Inspect distant terrain, vegetation and buildings in Video2GPX](0247-video2gpx-distant-landscape.md) | proposed |
| 0248 | [Estimate roof levels in absolute coordinates](0248-video2gpx-roof-survey.md) | proposed |
| 0249 | [Split roof planes and test height references separately](0249-video2gpx-roof-facets.md) | proposed |
| 0255 | [Make catalogue filters visible and reversible](0255-visible-catalogue-filters.md) | proposed |
| 0256 | [Check video ranges before reuse and select the Mac renderer by capability](0256-verified-video-ranges-and-native-playback.md) | proposed |
| 0257 | [Cancel pending requests and isolate native jobs across restarts](0257-cancellation-and-late-replies.md) | proposed |
| 0258 | [Share contract registration and test each host profile](0258-host-contracts-and-plugin-profiles.md) | proposed |
| 0259 | [Separate plugin identity from the rights of one start](0259-plugin-lifetime-and-restarts.md) | proposed |
| 0260 | [Reattach to a native package download after a page reload](0260-native-downloads-after-reload.md) | proposed |
| 0261 | [Own child processes and revoke stale stream writes](0261-native-workers-and-stream-ownership.md) | proposed |
| 0262 | [Bind device inputs to one connection attempt](0262-connection-scoped-device-inputs.md) | proposed |
| 0263 | [Put areas below the mobile page and global actions in a menu](0263-mobile-main-menu.md) | accepted |
| 0264 | [Avoid curved left accents on rounded boxes](0264-no-side-accents.md) | proposed |
| 0265 | [Keep video junctions independent of the renderer](0265-route-identity-and-renderers.md) | proposed |
| 0267 | [Own route rendering by session and native layers by window](0267-route-sessions-and-native-layers.md) | proposed |
| 0268 | [Notifications at the bottom of the main screen](0268-notifications-at-the-bottom.md) | proposed |
| 0269 | [Ask the FIT exporter for the file before upload](0269-fit-export-before-upload.md) | proposed |
| 0270 | [Save one ride at a time and bind provider work to the account](0270-ride-save-and-account-lifetimes.md) | proposed |
| 0271 | [Open the briefing after the host accepts the selection](0271-briefing-handoff.md) | proposed |
| 0272 | [Keep ride decisions with their consumers](0272-route-rules-and-presentation.md) | proposed |
| 0273 | [End UI work with its owning component](0273-shell-component-lifetime.md) | proposed |
| 0274 | [Select each built-in plugin once](0274-built-in-plugin-selection.md) | proposed |
| 0275 | [Check plugin code with the workspace rules](0275-plugin-quality-checks.md) | proposed |
| 0276 | [Verify a common Rust minimum for both shells and the shared crates](0276-shared-rust-minimum.md) | proposed |
| 0277 | [Keep the Video2GPX sample rate in Scenic](0277-video2gpx-scenic-sampling.md) | proposed |
| 0278 | [Fit the optional camera path before writing the result](0278-video2gpx-camera-step.md) | proposed |
| 0279 | [Take the ride's heights from the LiDAR terrace](0279-video2gpx-terrace-profile.md) | proposed |

★ The number is used twice; see above.
