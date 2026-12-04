<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0116: Strava Integration, Per-Field Profile Writability, and Multi-Target Ride Uploads

Status: accepted on 2026-11-27. Builds on [ADR 0048](0048-intervals-icu-connection-and-training-plan.md), [ADR 0064](0064-ride-debriefing-and-activity-upload.md), [ADR 0075](0075-data-sources-for-the-athlete-profile-and-the-training-plan.md), [ADR 0076](0076-done-workouts-from-every-provider.md), [ADR 0078](0078-drafts-for-external-data-sources-and-request-budget.md), [ADR 0079](0079-relay-and-mailbox-client.md), and [ADR 0082](0082-zones-in-the-athlete-profile.md).

## Context

`ridrs` connects to `intervals.icu` for athlete profiles, planned workouts, workout libraries, completed-ride history, ride uploads, and encrypted webhook updates via the `ridrs.app` relay. Riders also want to connect **Strava** (`provider: 'strava'`) to upload finished rides, merge completed rides in the Training calendar, read their athlete profile (name, FTP, weight, heart rate and power zones), update their weight, and receive real-time activity and deauthorization updates.

Strava's API v3 differs from `intervals.icu` in four architectural ways:

1. **Confidential OAuth 2.0 client & expiring tokens.** Strava does not support public PKCE clients without a `client_secret`: both `authorization_code` exchange and `refresh_token` exchange at `POST https://www.strava.com/oauth/token` require `client_secret`, and `access_token` expires after 6 hours (`expires_at`). Because `ridrs` is open source (`AGPL-3.0-or-later`), `STRAVA_CLIENT_SECRET` cannot live in distributed client code.
2. **Partial profile writability and no planned workouts or library.** Strava exposes `GET /api/v3/athlete` (name, weight, FTP) and `GET /api/v3/athlete/zones` (heart rate zones in bpm and power zones in watts), but `PUT /api/v3/athlete` writes **only `weight`** — FTP, maximum heart rate, and zones have no write endpoint. Strava has no public API for planned workouts (`training.calendar`) or workout libraries (`training.library`), and no `DELETE /api/v3/activities/{id}` endpoint (`training.history` is read-only).
3. **Second ride-upload target (ADR 0075, C.12).** Until now `training.upload` was keyed by `sessionId` alone and `ui-debriefing` hardcoded `intervals.icu`. In `PluginHost`, the first plugin to write a key in a state topic owns that key, so two upload providers cannot share the bare `sessionId` key, and riders need to choose which connected services receive finished rides.
4. **Asynchronous upload processing & mandatory webhook deauthorization.** `POST /api/v3/uploads` returns `201` with an upload id while Strava processes the FIT file asynchronously (`GET /api/v3/uploads/{id}`), and Strava's API Agreement requires purging an athlete's stored data when they deauthorize the app.

## Decision

### 1. Stateless OAuth & Refresh Proxy on `https://ridrs.app` (`web/`)

- **`STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`** live on the existing Cloudflare Worker (`web/`); the public `CLIENT_ID` is also a constant in `planner-strava`.
- **Two stateless proxy endpoints** on `https://ridrs.app`:
  - `POST /strava/oauth/token` (`{ code }` → `POST https://www.strava.com/oauth/token` with `grant_type=authorization_code`)
  - `POST /strava/oauth/refresh` (`{ refresh_token }` → `POST https://www.strava.com/oauth/token` with `grant_type=refresh_token`)
  Neither stores nor logs tokens, and both are IP rate-limited in D1.
- **Sign-in redirect & scopes.** Requests `read,profile:read_all,profile:write,activity:read_all,activity:write` against `https://www.strava.com/oauth/authorize`. In loopback mode (`tauri dev`), uses `http://127.0.0.1:<port>/oauth/callback` (whitelisted by Strava alongside `ridrs.app`); with deep links, uses `https://ridrs.app/strava/oauth/callback` → `ridrs://oauth/strava?code=…&state=…&scope=…` (with `/strava/oauth/result` and `/strava/oauth/status`). Because Strava lets athletes uncheck scopes during consent, `planner-strava` records the granted `scope` list alongside the tokens in `storage.secrets` (`strava.tokens`: JSON `{ accessToken, refreshToken, expiresAt, scopes }`).
- **Single-flight refresh & disconnect.** Before any Strava API call within 5 minutes of `expiresAt` (or once on HTTP 401), `planner-strava` refreshes via `/strava/oauth/refresh` and updates `strava.tokens`. An `invalid_grant` (400/401) removes `strava.tokens` and sets `training.account` (`strava`) to `failed` with `token-rejected`. Disconnect calls `POST https://www.strava.com/oauth/deauthorize` (best effort), deletes the mailbox registration, and removes `strava.tokens` and `training/strava-cache.json`.

### 2. Shared `@ridrs/remote-provider` Package

- Provider-neutral transport helpers (`gateway.ts`, `range.ts`, `pkce.ts`, and the encrypted relay client `mailbox.ts`, `mailbox-crypto.ts`, `mailbox-socket.ts`) move from `planner-intervals-icu` into the private internal workspace package **`@ridrs/remote-provider`** (`packages/remote-provider`, `AGPL-3.0-or-later`), keeping existing `intervals.icu` secret keys and cache/state paths unchanged while sharing one implementation with `planner-strava` (AGENTS.md rules 5 and 8).

### 3. Per-Field Profile Writability (`DataSource.writableFields`)

- `DataSource<D>` (`@ridrs/contracts`, `Apache-2.0`) gains optional `writableFields?: readonly string[]`. When `writable` is `true` and `writableFields` is omitted, every field is writable (`ridrs`, `intervals.icu`). When `writableFields` is present, only the listed fields are writable.
- `planner-strava` owns key `'strava'` of `athlete.profile` with `remote: true`, `writable: hasScope('profile:write')`, and `writableFields: ['weight']`. It converts Strava's `power.zones` from watts to `% FTP` when `ftp > 0` and `heart_rate.zones` from bpm (`max: -1` → open last zone). `athlete.profile.update` writes changed `weight` via `PUT /api/v3/athlete` and answers `{ ok: false, reason: 'read-only' }` for any other field or missing scope.
- `ui-area-me` checks writability per field (`ftp`, `weight`, `maxHeartRate`, `powerZones`, `heartRateZones`), enabling the `weight` stepper and draft Save/Discard for Strava while keeping FTP, max HR, and zones read-only with a clear note.

### 4. Multi-Target Ride Uploads (`training.upload` & `data.upload-targets`)

- **`training.upload` keys** become `uploadKey(service, sessionId)` (`${service}:${sessionId}`) so multiple plugins report upload progress for the same `sessionId` without ownership conflict; `TrainingAccount` gains optional `label`.
- **Upload target choice.** `dataUploadTargetsState` (`data.upload-targets`, key `'targets'`, `{ disabled: ProviderId[] }`) and `dataToggleUploadService` (`data.toggle-upload`), owned by `ui-settings` and persisted in `data-sources`, let the rider toggle upload providers in a **"Ride uploads"** row of chips on the Settings page. Every account in `training.account` defaults to enabled unless unchecked.
- **Debriefing.** `ui-debriefing` uploads to all enabled connected targets in parallel once the FIT file is ready, closes to `main` when all enabled targets reach `uploaded`, retries only un-uploaded targets on **Try again**, and offers per-service **Reconnect \<label\>** on `token-rejected`.
- **Async Strava upload.** `planner-strava` posts FIT `multipart/form-data` (`file`, `data_type: 'fit'`, `external_id: linkIdOf(sessionId)`, `sport_type: 'VirtualRide'`; no `trainer` flag, see the amendment) to `POST /api/v3/uploads` and polls `GET /api/v3/uploads/{id_str}` until `activity_id` is assigned (`uploaded`), Strava reports a duplicate of an existing activity (`uploaded`), or processing fails (`rejected`).

### 5. Completed Rides, Branding, Request Budget & Relay Webhooks

- **History (`training.history` key `'strava'`, `writable: false`).** Reads cycling activities (`GET /api/v3/athlete/activities?after=…&before=…&per_page=100`, 15-minute validity + `training.range.load` up to 42 days); `trainingLoad` stays unset so Strava's Relative Effort (`suffer_score`) is not mislabeled as TSS. Cross-provider merge (`sameRide` in `ui-area-training`) merges non-ridrs rides within 5 minutes of the same sport even when third-party `externalId`s differ, while keeping distinct `ridrs` sessions separate. Rides present on a read-only provider remain non-draggable into the Recycle Bin so the calendar never promises a deletion it cannot complete on Strava.
- **UI & Brand Guidelines.** `ui-strava` contributes `strava-connection` to `me/connection` using *"Connect with Strava"* / *"Mit Strava verbinden"*.
- **Relay Webhooks.** `POST /devices` accepts `provider: 'strava'` (`athlete_id = "strava.<id>"`). `GET /strava/webhook` answers Strava's hub challenge; `POST /strava/webhook` seals `STRAVA_ACTIVITY_CREATED`, `STRAVA_ACTIVITY_UPDATED`, and `STRAVA_ACTIVITY_DELETED` events for the athlete's devices, and on `athlete` deauthorization (`authorized: 'false'`) immediately deletes all queued activity rows for `strava.<owner_id>` in D1 and delivers a payload-free `STRAVA_DEAUTHORIZED` event so the app forgets its tokens and cache.

## Consequences

- New internal package `@ridrs/remote-provider`, new plugins `planner-strava` and `ui-strava`, extended relay endpoints under `/strava/*`, and Tauri HTTP/opener/deep-link permissions for Strava.
- Zero new third-party runtime dependencies.
- Strava's default app rate limits (100 non-upload requests / 15 min, 1,000 / day) are respected by the 5 req/s gateway, 1 h profile validity, 15 min history validity, and push webhooks (< 30 requests on a typical day).

## Delivery

The decision ships in two steps, each with its scenarios first (AGENTS.md rules 1 and 3):

1. **Account, profile and uploads** (`feat/strava`): the relay's token proxy and webhooks (`web/`), `@ridrs/remote-provider`, `writableFields`, the upload targets in Settings and the debriefing, `planner-strava` (connect, single-flight refresh, disconnect, athlete profile with zones, weight writes, FIT uploads with processing polls) and `ui-strava`. `planner-strava` uses the relay's mailbox only to report a deep-link sign-in.
2. **History and webhook delivery** (follow-up): `training.history` from Strava with the cross-provider merge in the calendar, the device registration with the relay, and the pickup of `STRAVA_ACTIVITY_*` and `STRAVA_DEAUTHORIZED` events.

The Strava API application of ridrs has the client id `301316` (`CLIENT_ID` in `planner-strava`, `STRAVA_CLIENT_ID` in `web/wrangler.toml`).

## Amendment (decided by the maintainer on 2026-12-04)

**No trainer flag on the Strava upload.** Changes "Async Strava upload" in section 4.

- *Context.* Rides uploaded with `trainer: '1'` showed neither the route nor the elevation on Strava, although their FIT files hold a position and an altitude every second (checked on a 58 km ride on the Amalfi coast). Strava reads the flag as a ride on a trainer without GPS; the developer forum reports the map hidden with it and shown without it. A FIT file Zwift uploaded has the same sport (cycling), sub-sport (virtual activity), positions and altitude as ridrs', and its rides keep their map and elevation on Strava.
- *Decision.* `planner-strava` posts `file`, `data_type: 'fit'`, `external_id` and `sport_type: 'VirtualRide'`, without `trainer`. `sport_type` alone marks the ride as virtual. `upload-to-strava.feature` checks that the flag is absent.
- *Consequences.* Rides uploaded before keep the flag; on Strava they are fixed by deleting the activity and uploading its FIT file again.
