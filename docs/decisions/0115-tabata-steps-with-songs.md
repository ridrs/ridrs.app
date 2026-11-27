<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0115: Tabata Steps with Songs

Status: proposed on 2026-11-26, on the maintainer's request that a repeat can leave out its last rest, for a tabata step of its own (8 × 20 s work with 10 s rest between them), and for a song of the public catalog of ridrs Workouts that plays in sync with it: as an MP3 where the device can download YouTube, else in YouTube's player.

## Decision

- **Skipping the last rest.** `WorkoutRepeat.skipLastRest`: a counted repeat leaves out its last step in its last round. The timeline (`stepsOfRound`) and so the player, the HUD, the chart and the numbers follow it. The exporters write such a repeat as one round fewer and the last round's steps without the last one (`withSkippedRestsWritten`), since no format holds it.
- **The tabata.** A repeat with `preset: 'tabata'`, 8 × (20 s at 140 % FTP, 10 s at 40 % FTP) with `skipLastRest`: Classic Tabata of ridrs Workouts. The editor adds it as a step kind of its own.
- **Its song.** `WorkoutRepeat.music`: a YouTube id with its `leadInSeconds`, the time from the song's start to its first work interval. The song starts that long before the repeat, so its intervals run with the repeat's. The music leads: a song always plays from its start, so a repeat with less time before it than the lead-in gets a lead-in step that makes up the rest (`TimelineMusic`). Choosing a song sets the repeat's rounds and lengths to the song's measured pattern, never a fixed 20/10 grid.
- **`music-tabata-songs`** reads the catalog of ridrs Workouts (`/workouts/catalog.json`, `v/<id>.json` for the timing) as the app state `music.song`, and provides `music.song-timing` and `music.song-fetch`. It downloads an MP3 with yt-dlp through `process.run` where the program is granted (grants are per app, ADR 0106: the installed YouTube downloader brings it) into the media storage, `music/tabata/<id>.mp3`. The editor fetches it when a song is chosen.
- **Playing.** `ui-widget-music`, a HUD widget of its own, plays the song (rendering reads, never drives): from the device in an `<audio>`, else in YouTube's embedded player (youtube-nocookie, steered by postMessage, no script of YouTube's in the app) as an overlay of 356 × 200 px at the bottom left, YouTube's smallest viewport being 200 × 200 px. The music leads: the song plays at its own speed and pauses and resumes with the ride; it is never pulled or pushed, only placed once where a continued ride begins in its middle. The workout does not halt while a song plays.
- **The workout follows the song.** The song's player says ahead, during the last 3 s before each interval of the song (GO, REST, DONE at the song's measured times), when on the ride's clock that interval will start (`ui.music-observed`: song second and time). `music-driver-ui` accepts it as the input `music.position`, recorded and replayed. The workout player moves the current timed step so that the step of that interval begins exactly then, and plans its next look for it; it also looks at the exact end of every timed step, not only on whole seconds, so steps of a song's fractional lengths change on the beat. What the song says (its counts, GO / REST / DONE, the coach's shouts; `music.song-timing` gives them as `cues`) shows big in the middle of the screen at the song's own time, popping in as on ridrs.app/workouts. The CSP allows frames of YouTube; the media scheme serves MP3 as `audio/mpeg`.

## Consequences

- Only YouTube ids and timings come from ridrs Workouts, never audio; an MP3 is the rider's own download.
- The song list needs ridrs Workouts online at ridrs.app/workouts; a workout keeps its song's id and timing without it.
- Playing audio without a gesture of the rider depends on the web view's autoplay policy, and an embed in the app's web view on YouTube accepting its origin; both are to be checked in the app.
