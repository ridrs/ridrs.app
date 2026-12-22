<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# FIT Without Garmin's SDK

## What Riders Get

Riding through an unfilmed stretch of a Scenic road preserves GPS and height. Confirming a skip shortens the ride and removes GPS and absolute height from the whole virtual cycling file. This keeps mapping services from drawing a line across the skipped road. The file retains your recorded distance, speed, power, heart rate, cadence and timer.

- **Every saved ride is a FIT file,** next to its recording, ready for intervals.icu, Strava, Garmin Connect or any other training platform. After the ride, the debriefing uploads it to the connected platforms the rider chose.
- **If the FIT export fails**, the ride stays on the device. In the debriefing, choose **Try again** to create the file and upload it, or **Save without upload** to keep the ride locally ([ADR 0269](../decisions/0269-fit-export-before-upload.md)).
- **Honest files.** A value that was not measured is left out, never written as 0, so a dropped heart-rate strap does not pull the average down. Pauses stop the timer, and no records are written while the ride stands.
- **FIT workouts both ways.** Workouts from a Garmin, Wahoo or any other FIT source import without loss, and every workout exports to FIT ([structured workouts](structured-workouts.md)).

## Why It Is Hard

- **The official SDK cannot ship.** Garmin's FIT SDK is licensed for internal use. Its licence forbids distributing it, and forbids putting it under any licence that requires the source to be disclosed. ridrs is AGPL and distributed, so the SDK must not be part of it in any form ([ADR 0034](../decisions/0034-fit-own-encoder-sdk-validation-only.md)).
- **FIT is a binary protocol with many details:** definition and data messages, local message types, base types with their own invalid values, scales and offsets, compressed timestamps, developer fields, both byte orders, two CRCs. A file that is almost right is refused by the platforms, often without a reason.
- **A ride is not a list of records.** Sensors report at their own rates, the physics at 100 Hz. A FIT file wants one record a second, a lap, a session and correct summaries.
- **The same ride must give the same file,** whether exported by the app at the finish or from the recording later.

## How ridrs Solves It

**An own encoder and decoder, checked by the official SDK in the tests only** ([ADR 0034](../decisions/0034-fit-own-encoder-sdk-validation-only.md), [ADR 0084](../decisions/0084-own-fit-decoder.md)):
- `@ridrs/fit` is written from the public FIT protocol documentation and profile 21.218. No code is copied from any SDK.
- The **encoder** writes the 14-byte header with its CRC, a definition before the first data message of each local type, little-endian data and the file CRC.
- The **decoder** reads what other tools write: normal and compressed timestamps, developer fields (kept opaque), both byte orders, 12- and 14-byte headers. It refuses a broken CRC or a truncated file with a diagnostic.
- `@garmin/fitsdk` is a devDependency of the root test workspace only. It is never imported from shipped code, never bundled and never distributed. Three guards enforce it:
  - the `dependency-cruiser` rule `fit-sdk-only-in-tests`;
  - the scenario "The official SDK is not part of ridrs";
  - `scripts/check-native-bundle.mjs`, which checks the built app.

**The activity from the recording, by a pure function** ([FIT export](../architecture/fit-export.md)):
- One record per whole second of the ride. Power, cadence and heart rate are the latest published values at that second; speed and distance come from the physics samples. An unavailable value is omitted.
- Timer events at every pause and resume; the timer time leaves the pauses out. One lap and one session, `cycling` / `virtual_activity`, with averages and maxima rounded to the field's resolution.
- `export-fit` follows the saved rides as app state: a saved ride without its FIT file is exported, a deleted ride's FIT file is removed, and a restart writes nothing twice ([ADR 0069](../decisions/0069-recording-devices-and-bridge-beside-the-bus.md)).
- The command line exports a recording with the same code, so the file is byte-identical.

**Uploads use the file as it is.** intervals.icu recognises a file it already has, and Strava reports a duplicate, which helps detect a repeated upload after a connection loss ([ADR 0064](../decisions/0064-ride-debriefing-and-activity-upload.md), [ADR 0116](../decisions/0116-strava-integration-and-upload-targets.md)).

## Measured

- **Every message, field number, base type, scale and enum value,** the CRC and determinism are cross-checked against the SDK's profile in Vitest.
- **Every exported file** is decoded by the SDK in the scenarios with `isFIT`, `checkIntegrity()` and `read()`, without errors (`tests/features/export/fit-export.feature`).
- **The CLI export is byte-identical** to the automatic one.
- **Pauses:** the timer stops in a pause, and no records are written while the ride stands (`fit-export-with-pause.feature`).
- **Workouts:** the SDK reads every FIT workout export, a ramp written as small steps included, and ridrs imports a workout the SDK wrote. Big-endian files, developer fields, broken CRCs and truncated files are covered (`tests/features/workout/import-fit.feature`).

## Try It

Export a recording headless ([getting started](../guide/getting-started.md#recordings)):

```bash
pnpm --filter @ridrs/headless start recording export-fit <file.ridrs> -o ride.fit
```

With real hardware: [recording and replay](../testing/manual-checks/recording-and-replay.md).

## Further

- Architecture: [FIT export](../architecture/fit-export.md), [recording and replay](../architecture/recording-and-replay.md).
- Decisions:
  - [ADR 0034](../decisions/0034-fit-own-encoder-sdk-validation-only.md): the own encoder, the SDK only validates;
  - [ADR 0064](../decisions/0064-ride-debriefing-and-activity-upload.md): the debriefing and the upload;
  - [ADR 0084](../decisions/0084-own-fit-decoder.md): the own decoder and FIT workouts;
  - [ADR 0116](../decisions/0116-strava-integration-and-upload-targets.md): Strava and the upload targets.
- Licensing: [LICENSING.md](../../LICENSING.md).
- Code: `packages/fit/`, `plugins/export-fit/`, `packages/workout/src/codecs/fit/`.
