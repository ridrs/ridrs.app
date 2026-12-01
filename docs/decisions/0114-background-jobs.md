<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0114: Background Jobs

Status: proposed on 2026-11-26, on the maintainer's request for one concept of work that runs in the background, first for downloads and the refinement of videos. Builds on [ADR 0112](0112-programs-that-outlive-a-reload.md) and [ADR 0110](0110-refining-a-route-after-its-download.md). Amended on 2026-12-01 at the maintainer's request: every job can be paused and resumed on its own on the page (`pause`, `job.pause`, `job.resume`), the refinement's action at the top of the main screen is removed, and the page lists the routes that wait for their refinement.

## Context

Two plugins already do long work in the background, each in its own way:

- **Downloads** (`download-ride-package`, the YouTube downloader outside the repository): `VideoDownloads` keeps an `AbortController` per route and says the state in `route.offer` (`availability`). The progress lives in the offer; cancelling goes through the downloader.
- **Refinement** (`video-refine`): `Refiner` says `waiting`, `refining` with progress, `done`, `skipped` or `failed` in `video.refinement`, by offer id; `video.refine` starts or cancels.

The rider sees each only where its plugin shows it (the route's card, the refinement status of the ride area). Nothing shows everything the app is doing, and after a page reload (ADR 0112) each plugin must find its own work again in its own way.

## Decision

### The job

A **job** is one piece of work the rider can recognise: a value of the app state **`job.entry`** (`@ridrs/contracts`, `jobSchema`), by a key its plugin owns. The architecture's own rules then carry it (ADR 0068): one owner per key, and the keyed services reach that owner.

| Field | Meaning |
|---|---|
| key | `<owner plugin id>:<its own id>`: `video-refine:<offer id>`, `route-download-jobs:<offer id>`. |
| `kind` | What sort of work: `download`, `refine`. The list says it in the rider's language and shows an unknown kind as it is. |
| `name` | The thing it works on, as the rider knows it: the route's title. The list shows *„Zwischenframes: Col de Pennes"*. |
| `status` | `queued`, `running`, `paused`, `done`, `failed`, `cancelled`. |
| `progress?` | Share done, 0 to 1. Absent: the list shows the work going on without a share. |
| `step?` | `{ done, of }` where the work goes in countable steps: *„Abschnitt 2 von 5"*. |
| `cancellable` | Whether `job.cancel` may stop it now; may change during the job. |
| `pause?` | Where the rider can pause the job: `pausable`, or `paused` once they did. A job paused by a ride is `paused` in its `status` only, so the list tells the two apart. |
| `reason?` | Why it failed. |
| `meta` | Flat strings and numbers that say what the job is about: `{ offerId }`. Not shown. |

Progress and cancelling are optional: a job without them is listed with its name and status.

- **`job.cancel`** (`{ key }`, keyed by `job.entry`) stops a cancellable job; for another it does nothing.
- **`job.pause`** and **`job.resume`** (`{ key }`, keyed by `job.entry`) pause one job and let it go on; for a job whose `pause` does not fit they do nothing. A pause outlasts a ride, not a restart of the app.
- **`job.dismiss`** (`{ key }`, keyed by `job.entry`) takes a job that is over out of the list.
- A job that is over stays until it is dismissed or the app starts again.

### After a reload

App state belongs to the host, not to the page: a reload of the page (ADR 0112) keeps every job, and the list shows them again at once. Its owner keeps them up to date as before. A UI plugin that shows its own jobs elsewhere, a route's card say, finds them by `kind` and `meta.offerId`, not by knowing the owner's keys.

At an app start the owners publish only what runs again: a route refined or downloaded before is no job.

### The first two owners

- **Downloads: plugin `route-download-jobs`.** It watches `route.offer` and makes a job of each offer it sees `fetching`, from any source and downloader, including those outside the repository: `progress` from the bytes, cancellable. While the package is unpacked (`importing`) the job runs on, no longer cancellable; `ready` makes it done, `failed` failed, anything else cancelled. `job.cancel` calls `route.cancel`. `job.pause` calls `route.cancel` too and keeps the job: what was fetched stays, and `job.resume` goes on from it with `route.fetch`, in the same quality, which the source says in the offer (`download`). Download on the route's card goes on with it too. A download that goes on after a reload is `fetching` again and so a job again, but cannot be paused: the source did not start it and does not know its quality. Nor can one being unpacked.
- **Refinement: `video-refine`.** A route is a job once the refiner finds a stretch of it to compute, not when it finds the route refined before. While a route is computed, the refiner looks through the routes that wait, reading only: those with a stretch to compute become jobs, those that need nothing are `done`, and those that cannot be refined are skipped at once. It does not look while a ride runs. Its status follows `video.refinement`: `waiting` is `paused` while a ride runs or the rider has paused the route and `queued` otherwise, `refining` is `running` with its progress and `step`, `skipped` by the rider is `cancelled`, any other skip and `failed` is `failed`. `job.cancel` cancels the refinement as `video.refine` does. `job.pause` keeps the route's place in the queue and gives the next one its turn: the stretches done stay, the one under way is computed again after `job.resume`.

### The move of media ([ADR 0131](0131-a-place-for-downloaded-media.md))

`media-place` holds the move while a ride runs or the rider has paused it, with the `pause` of `storage.media-places`.

### The list: plugin `ui-jobs`

- **A page `jobs`** lists every job, running first, then waiting, then over: kind and name, a bar for the progress (moving without a share where there is none), step and share or the status, *Pausieren* or *Fortsetzen* where `pause` says so, *Abbrechen* where `cancellable`, *Entfernen* where over.
- **An entry in the menu's footer** (`menu/footer`, beside the bin), with the number of jobs not yet over. It shows only while there is a job, so the menu stays as it was when nothing runs.
- It knows nothing about downloads or refinement: what it shows is what the owner said.
- It is off the ride path (rule 12): buttons, reached with the pointer.

## Consequences

- The rider sees in one place what the app does in the background, and which video gets its in-between frames, and can cancel it there.
- A new kind of background work needs only its owner to set `job.entry` and to answer `job.cancel` and `job.dismiss`, and `job.pause` and `job.resume` where its jobs say `pause`; the list needs nothing.
- `route.offer` and `video.refinement` and the job say the same progress twice. Accepted: the cards and the ride area read the former as before.
- `meta` is visible to every plugin through the state: it must not carry secrets.
- A route the rider brings (`importing` without a download first, ADR 0093) is no job yet.
- Not covered: limits of jobs at once (each owner runs one at a time today), jobs that outlive the app, and notifications when a job ends.
