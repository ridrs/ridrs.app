<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# The Local Environment

## The Native App on the Mac

- The native app runs only with `pnpm --filter @ridrs/native tauri dev`, from the root of the worktree, in the maintainer's terminal (see below). It shows up as `ridrs-native`, with the current code and hot reload. Changes to the UI and TypeScript reach a running `tauri dev` by themselves; Rust changes rebuild and restart it.
- **Never open a bundled `ridrs.app`** (`apps/native/src-tauri/target/{debug,release}/bundle/macos/`, also found by Spotlight and `open -a ridrs`): it holds the code of its last `tauri build`.
- **Agents do not start the Mac app.** macOS asks the *responsible process* for Bluetooth permission: for a command an agent runs, that is the agent's app (Claude, an IDE), not a terminal. It has no `NSBluetoothAlwaysUsageDescription`, so macOS kills `ridrs-native` as soon as it touches Bluetooth (`__TCC_CRASHING_DUE_TO_PRIVACY_VIOLATION__` in `~/Library/Logs/DiagnosticReports/ridrs-native-*.ips`). The agent's own terminal panel is the same. No workaround is known that keeps the app's real Bluetooth.
- **The maintainer starts the app.** Ask the maintainer to run `pnpm --filter @ridrs/native tauri dev` in their own terminal (Terminal.app, iTerm) from the worktree, then work against it with the [debug bridge](debugging.md) (it needs no Bluetooth). Before asking, check whether it already runs, and from which worktree: `ps -eo pid,command | grep "tauri dev"` and the path of its `vite`.
- `screencapture` fails from an agent's process too (no screen recording permission). Use `pnpm debug:app screenshot`, or ask the maintainer to look.

## Prerequisites

- Use Node with built-in TypeScript stripping for the dependency and bundle checks. The host selection contains only erasable TypeScript.
- Rust 1.90 or later through `rustup`. The shell may have no `cargo` on the `PATH` (Homebrew `rustup` without proxies): `export PATH="$HOME/.rustup/toolchains/stable-aarch64-apple-darwin/bin:$PATH"`.
- Android: the Android SDK and NDK (`ANDROID_HOME`, `NDK_HOME`, `JAVA_HOME`) and the Rust target `aarch64-linux-android`. Use Android Studio's JDK: the lint step of release builds crashes on an OpenJ9 JDK.
- iOS: Xcode, `xcodegen` and CocoaPods.
- `pnpm typecheck`, `pnpm lint` and `pnpm test` need none of these.

### Checking a Mac release without starting it

If `rust-objcopy` reports a missing `@rpath/libLLVM.dylib`, the build can finish with debug information still present. On an Apple Silicon Mac with the rustup toolchain above, pass the toolchain library directory to Node directly. Some launchers drop the environment variable. From the worktree root, use a fresh temporary target so Cargo actually reruns the affected steps.

```sh
(
  cd apps/native || exit 1
  export DYLD_FALLBACK_LIBRARY_PATH="$(rustc --print sysroot)/lib:/usr/local/lib:/usr/lib"
  target=$(mktemp -d) || exit 1
  export CARGO_TARGET_DIR="$target"
  node node_modules/@tauri-apps/cli/tauri.js build --bundles app &&
    codesign --verify --deep --strict --verbose=2 "$target/release/bundle/macos/ridrs.app"
)
```

Check the output for stripping warnings and remove the temporary build directory after verification. This checks the local ad hoc signature. Hardware checks still need the maintainer's running development app.

## Android Phones and the Companion

- Building, signing and installing the release companion over `adb`, step by step: [release-companion-android.md](../guide/release-companion-android.md).
- Developer companion with dummy trainers, the emulator's mDNS limit and the probe: [getting started](../guide/getting-started.md#a-phone-as-the-bluetooth-link).
- `adb devices -l` must list the phone as `device`. If a phone paired for wireless debugging is missing, restart adb: `adb kill-server && adb start-server`.

## Tests

- `pnpm test` runs Vitest, then Cucumber twice: the Node scenarios, then the `@ui` scenarios (`--profile ui`). The `ui` profile takes about six minutes, longer than a shell's default timeout: run `pnpm test` in the background.
- **Tests need no Bluetooth.** No scenario loads `transport-ble-noble` without disabling it, and `RIDRS_BLE_NOBLE_FAIL_LOAD=1` keeps noble from starting at all (ADR 0009). A test run that an agent's shell sees end with exit code 137 and no output was killed (`SIGKILL`), most often for memory, not for Bluetooth. To find the scenario, run the profile with `--format message:<file>.ndjson` and read the last `testCaseStarted`; then run that scenario alone with `--name` and watch its memory (`ps -o rss= -p <pid>`). An `<img>` in a `@ui` scenario's DOM (happy-dom) once ran to 4.5 GB this way: a purely decorative picture is a CSS background. `assert.equal(domNode, null)` inside `waitFor` does the same when `domNode` is still mounted on the first check, because `node:assert` formats the whole happy-dom tree for its diff: write `assert.ok(domNode === null)`.
- **Never stop processes by name** (`pkill -f cucumber-js`, `pkill -f vitest`): other agents run tests in their own worktrees on the same machine. Stop your own background task by its id.
- Test both shells with their lockfiles and each library from its own directory so Cargo reads the [resolver policy](../../crates/.cargo/config.toml). Use the exact minimum when checking compiler compatibility ([ADR 0276](../decisions/0276-shared-rust-minimum.md)). For a Mac release, use the same toolchain for the [release check](#checking-a-mac-release-without-starting-it).

```sh
(
  set -e
  export RUSTUP_TOOLCHAIN=1.90.0
  rustc --version
  for shell in apps/native/src-tauri apps/companion/src-tauri
  do
    (cd "$shell" && cargo test --locked)
  done
  for crate in crates/ridrs-ble crates/ridrs-bridge crates/ridrs-media crates/ridrs-secrets
  do
    (cd "$crate" && cargo test)
  done
)
```
