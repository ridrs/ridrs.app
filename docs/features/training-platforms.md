<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# intervals.icu and Strava, Without Waste

## What Riders Get

- **The training plan comes in.** Connect intervals.icu once, and the planned workouts of the next 14 days show up, the next one as a tile on the Ride screen. The athlete profile comes with them: FTP, weight, heart-rate values and the zones.
- **Rides go out.** After every ride, the compact debriefing lets the rider edit the ride's title, toggle each connected integration (`intervals.icu`, Strava) for that ride, choose which screenshots and generated 16:9 data screenshot to save on this device, and upload the FIT file ([ADR 0156](../decisions/0156-compact-ride-debriefing-dialog.md)).
- **Partial saves are visible.** A failed image or upload leaves the recording on this device. **Try again** retries the failed work and skips destinations that succeeded. If a reply was lost, ridrs first checks the upload id or recent activities when the account permits it. A provider may take time to list a new activity ([ADR 0270](../decisions/0270-ride-save-and-account-lifetimes.md)).
- **A failed recording is explicit.** If the recorder is missing or the recording fails, the dialog explains what happened and offers **Close**. If deletion fails, the dialog stays open so you can try again.
- **Both ways.** Planning a ridrs workout into the intervals.icu calendar sends its content, not only its name. Changing FTP or weight in ridrs writes it back to the profile source the rider chose. A new FTP found by a ride ([the FTP test](ftp-test.md)) is adopted the same way, and intervals.icu's *FTP estimate min duration* (`ftp_est_min_secs`) sets the window for a new FTP from sustained power when it lies between 10 and 60 minutes.
- **One history.** Rides done on this device, on intervals.icu and on Strava appear once, merged by the reader.
- **Changes arrive by themselves.** A workout moved on intervals.icu, or a ride uploaded from a head unit, shows up without a refresh button.
- **No passwords in ridrs.** Sign-in happens in the browser of the platform.

## Why It Is Hard

- **A desktop app cannot keep a secret.** Anything shipped in the app can be read out of it, so a client secret in the app is no secret.
- **Tokens must be stored safely, and quietly.** The macOS Keychain asked for the login password after every development build, because each build is signed anew.
- **Request budgets are real.** Every click on "Raise FTP" would be a request; a start read six resources. A rider who rides daily would reach the platform's limit by the app's design, not by need.
- **Polling is wasteful, webhooks need a public URL.** A desktop app has none.
- **Neither side may silently overwrite the other.** A workout edited on intervals.icu must not be replaced by an older copy from ridrs.
- **None of it may touch the ride.** Accounts, downloads and uploads must not end up in the recording, or a replay would upload again.

## How ridrs Solves It

**Sign-in without a secret in the app:**
- intervals.icu: OAuth 2 with PKCE as a public client, so no client secret exists anywhere in ridrs. The verifier and challenge use Web Crypto, without a library ([ADR 0048](../decisions/0048-intervals-icu-connection-and-training-plan.md)).
- Strava needs a client secret. It lives only on the project's Cloudflare Worker, which exchanges and refreshes tokens through two stateless endpoints. ridrs records which scopes the athlete actually granted ([ADR 0116](../decisions/0116-strava-integration-and-upload-targets.md)).
- The redirect comes back on a loopback port, or through `ridrs.app` as a `ridrs://` deep link where the app can receive one ([ADR 0049](../decisions/0049-http-and-loopback-sign-in-in-the-native-app.md), [ADR 0079](../decisions/0079-relay-and-mailbox-client.md)).

**Secrets that never ask** ([ADR 0053](../decisions/0053-secrets-in-an-encrypted-app-file.md)): one file, `secrets.bin`, encrypted with AES-256-GCM, under a key derived from the machine id with HKDF. The file is outside every folder the web view can reach, and a copy on another machine is useless. On Android, the Keystore holds the key. Tokens never appear in an event, a log, a recording or an app file.

**Data sources, not sync** ([ADR 0075](../decisions/0075-data-sources-for-the-athlete-profile-and-the-training-plan.md)): the athlete profile and the calendar each have one source, chosen by the rider: this device or intervals.icu. Nothing is copied between them. The workout library and the history read from every provider at once.

**A request budget by design** ([ADR 0078](../decisions/0078-drafts-for-external-data-sources-and-request-budget.md)):
- Changes bound for a remote source are drafts, sent by one explicit Save. 75 → 80 → 75 kg is no change and sends nothing.
- Every resource has a validity: the athlete for an hour, the plan for 15 minutes, the library for a day. A start with a valid cache sends nothing; a stale cache is shown at once and read again in the background.
- One gateway sends every request to intervals.icu: at most 5 a second, writes in the same queue, `Retry-After` honoured on HTTP 429, never a retry on its own. It counts the requests per day and purpose.

**Pushed changes through a sealed mailbox** ([ADR 0079](../decisions/0079-relay-and-mailbox-client.md)):
- A small relay at `ridrs.app` receives the platforms' webhooks and **seals each event for the one device it belongs to**: X25519, HKDF-SHA256 and AES-256-GCM. The relay cannot read an event later.
- The app collects its mailbox at start and after a connect, and over a WebSocket while it runs. Every request is signed with the device's Ed25519 key, with strictly rising timestamps.
- A moved workout arrives with its content, so applying it costs no request. Events caused by ridrs' own writes are ignored.
- The crypto is pure JavaScript (`@noble/*`, audited), so the same code runs on every platform and in the scenarios.

**Neither side overwrites the other** ([ADR 0087](../decisions/0087-calendar-sync-with-content-intervals-icu.md)): an entry planned from a ridrs workout follows later edits of that workout. If the entry changed on intervals.icu, ridrs keeps intervals.icu's version and drops the link.

**Beside the ride, never in it** ([ADR 0068](../decisions/0068-app-state-and-services-beside-the-bus.md)): accounts, plans and uploads are app state and services. They are not recorded, so a replay or a continued ride never signs in, downloads or uploads. A value the ride needs, such as the FTP, enters it as an input when it starts.

## Measured

- **The budget:** a typical day under 30 requests to intervals.icu, the worst case under 100. A start with a valid cache sends none. The simulated intervals.icu counts requests by method and path, so the scenarios assert the budget (`tests/features/training/request-budget.feature`).
- **The mailbox format** is pinned by a test vector, `tests/fixtures/mailbox/mailbox-v1.json`, copied from the relay's own (`web/test-vectors/`).
- **Simulated services:** intervals.icu, Strava, the mailbox and its socket are simulated in `tests/support/`. Scenarios cover sign-in, refused and expired tokens, uploads and duplicates, the calendar content and the merged history (`tests/features/training/`).
- **Checked against the real service:** a sign-in from the Mac app on a random loopback port works against the redirect registered without a port.

## Try It

In the native app: Settings › Data & connections, connect intervals.icu or Strava, then finish a ride and save it in the debriefing.

Without accounts, the scenarios run against the simulated services:

```bash
NODE_OPTIONS="--import tsx" npx cucumber-js tests/features/training
```

## Further

- The relay: [web](../../web/README.md) and its [protocol](../../web/PROTOCOL.md).
- Architecture: [app state and services](../architecture/app-state-and-services.md).
- Decisions:
  - [ADR 0048](../decisions/0048-intervals-icu-connection-and-training-plan.md): intervals.icu;
  - [ADR 0053](../decisions/0053-secrets-in-an-encrypted-app-file.md): secrets;
  - [ADR 0064](../decisions/0064-ride-debriefing-and-activity-upload.md): the upload;
  - [ADR 0075](../decisions/0075-data-sources-for-the-athlete-profile-and-the-training-plan.md): data sources;
  - [ADR 0076](../decisions/0076-done-workouts-from-every-provider.md): the merged history;
  - [ADR 0078](../decisions/0078-drafts-for-external-data-sources-and-request-budget.md): drafts and the request budget;
  - [ADR 0079](../decisions/0079-relay-and-mailbox-client.md): the relay and the mailbox;
  - [ADR 0082](../decisions/0082-zones-in-the-athlete-profile.md): zones;
  - [ADR 0087](../decisions/0087-calendar-sync-with-content-intervals-icu.md): planned workouts with their content;
  - [ADR 0116](../decisions/0116-strava-integration-and-upload-targets.md): Strava.
- Code: `plugins/planner-intervals-icu/`, `plugins/planner-strava/`, `plugins/profile-local/`, `plugins/history-ridrs/`, `crates/ridrs-secrets/`, `web/`.
