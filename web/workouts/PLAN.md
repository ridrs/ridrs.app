<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ridrs Workouts – plan

A sister site to Scenic, served under **ridrs.app/workouts**. It lists YouTube workout videos, plays
one in an embedded YouTube player, and shows the workouts that fit the video, a timeline of its
intervals and text overlays in sync. The first catalogue is the Tabata Songs channel: 142 videos,
already analysed by `experiments/tabata-sync`.

## 1. What already exists

| Source | What it holds | Use |
|---|---|---|
| `music/Tabata Songs/YouTube/tabata-metadata.json` (engine 0.3.0, schema 1.0.0) | 142 tracks with `youtubeId`, BPM, `workout.intervals` (warm-up / work / recovery / cool-down with start, end and confidence), `countdowns` and `countingPoints` (spoken "5…4…3…2…1", with times and labels) | the only input for phase 1 |
| Pattern spread | 138 × 8 × (20 s + 10 s), 3 × 21/9, 1 × 19/11 | always use the measured times, never a fixed 20/10 grid |
| `web/scenic` | Worker + D1 + static site, `player.js` (YouTube player with a synced pointer), i18n, legal pages, `scripts/wrangler.mjs`, Service Binding from ridrs.app | copy its structure; reuse the player and the build |

**Note on "extracted text":** the metadata holds the spoken countdown labels and the interval types,
not a full transcript and no on-screen text from the video. Phase 1 builds the overlays from these.
A transcript (whisper words) or OCR of the video's own timer would be a separate engine step (phase 4).

## 2. Architecture

Keep it smaller than Scenic: there is no map, no admin route editor and no daily refresh to start with.

- `web/workouts/`: its own Worker with static assets (same pattern as Scenic, `BASE_PATH=/workouts`),
  bound into ridrs.app like `/scenic/*`.
- **No D1 in phase 1.** The build turns the metadata into static JSON:
  - `dist/workouts/catalog.json`: id, title, song title, duration, BPM, pattern (rounds × work/rest), confidence, thumbnail URL (`i.ytimg.com`).
  - `dist/workouts/v/<youtubeId>.json`: the timeline (intervals, countdowns) for one video.
  Commercial music stays out: only YouTube ids and timings are published, never audio.
- `scripts/build.mjs`: reads the metadata (path found by walking up, overridable by
  `WORKOUTS_TABATA_METADATA`), validates it with the zod schemas of `tabata-sync/contracts`, skips
  tracks with `workout.detected=false` or confidence < 0.8 (lists them).
- D1 and an admin come later, when editorial fields or other channels arrive (phase 3).

## 3. Workout model

A workout is a **power recipe** applied to a video's intervals, not a fixed list of durations. That way
one recipe fits every video of the pattern, and the times always come from the video.

```js
// site/lib/recipes.js (pure, unit-tested)
{ id, name, fits: { work: [15, 25], rest: [5, 15] },   // seconds, the pattern it suits
  warmup: 0.55, work: 1.70, recovery: 0.50, cooldown: 0.50 } // fraction of FTP
```

Resolve `video intervals × recipe × FTP` → list of `{ startSec, endSec, type, pct, watts }`.

Starter recipes (FTP default **250 W**, editable, saved in `localStorage`):

| Recipe | Work | Rest | Note |
|---|---|---|---|
| Classic Tabata | 140 % | 40 % | below the ≈ 150 % FTP (115 % of VO2max power) at which 7–8 bouts are still doable. The original "170 % VO2max" (≈ 225 % FTP) allows only ~4 |
| Norwegian Tabata | 125 % | 105 % | average 118 % FTP (≈ 90 % MAP); no real rest |

Sources and the reasoning are in `site/lib/recipes.js`. The first idea, 136 % / 120 % (340 / 300 W at 250 W FTP), averages 131 % FTP ≈ 98 % of MAP: near-maximal for 4 min, so it was dropped.

Percent is the stored truth; watts are shown for the chosen FTP, rounded to 5 W. Warm-up and
cool-down get a separate low value so the curve does not drop to zero.

"Fits" decides which recipes show for a video (all four for 20/10; future 40/20 or 30/30 videos would
get their own recipes). Export the resolved workout as `.zwo` and `.erg`/`.mrc` so it can run in
ridrs, Zwift or a head unit (phase 2).

## 4. Front end

- **List page** `/workouts/`: cards (thumbnail, song, artist, duration, BPM, pattern chip), search over
  titles, filter by BPM range and pattern, sort by title / BPM. Filter in the browser like Scenic.
- **Video page** `#v=<youtubeId>&r=<recipe>&ftp=250`:
  - YouTube iframe (two-click privacy embed from Scenic's `player.js`, `youtube-nocookie.com`).
  - **Recipe picker** with the fitting recipes and the FTP field.
  - **Timeline** under the player: a bar per interval, height = % FTP, colour by type (warm-up,
    work, recovery, cool-down), a playhead from `player.getCurrentTime()` polled with
    `requestAnimationFrame`, click to seek. Shows watts and % on hover.
  - **Overlay** on top of the iframe (pointer-events off): current phase, round "3 / 8", target
    watts and %, time left in the interval, and the countdown labels ("5 4 3 2 1 GO") at their
    measured `timeSec`. Overlay events are scheduled from the timeline, so a seek or pause just
    re-reads the current time.
- Sync: the video timeline *is* the clock, no offset needed, since the analysis ran on the YouTube
  audio itself. Show the interval confidence and fall back to a plain grid look below 0.8.
- i18n (de/en) and the legal pages copied from Scenic.

## 5. Phases

1. **Static MVP:** build script → JSON, list page, video page with iframe, recipe picker,
   timeline, overlay. Tests for `recipes.js` and the timeline resolver (`node --test`).
2. **Exports and app link:** `.zwo` / `.erg` download; a ridrs deep link that starts the resolved
   workout in ERG mode with the YouTube video in sync.
3. **More catalogue:** D1, small admin (hide video, correct intervals, add recipes), other channels
   and patterns (40/20, 30/30, pyramids), run through the same engine.
4. **Richer text:** whisper transcript or OCR of on-screen text as extra overlay tracks; the engine
   writes them into the metadata as `textEvents: [{ timeSec, endSec, text, source }]`.

## 6. Open questions

- Recipe values: are 170 % / 50 % and 136 % / 120 % the defaults you want, or other classic values?
- Should the site live under ridrs.app/workouts or inside Scenic as a second tab?
- Embeddability: check that all 142 videos allow embedding (YouTube API `status.embeddable`) during the build.
