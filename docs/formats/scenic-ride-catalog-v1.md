<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ridrs Scenic ride catalog, version 1

The video routes that ridrs Scenic (`web/scenic`, served under ridrs.app/scenic) offers for riding in the app: every published entry with a ride package (the rides of Fred Van Gestel), and every published YouTube video at Lokalisierungsstufe 3 or better with elevations, from its synced track or its route's profile, whose package without video Scenic builds and whose video the app's YouTube downloader fetches (ADR 0105). The app's video source reads it instead of a catalog bundled with a plugin.

- **Request:** `GET <scenic>/api/ride/v1/catalog.json`, e.g. `https://ridrs.app/scenic/api/ride/v1/catalog.json`.
- **Caching:** the answer carries an `ETag` (a hash of the body) and `Cache-Control: public, max-age=600`. A request with `If-None-Match` set to the current tag gets `304 Not Modified` without a body.
- **Visibility:** an entry is listed only while it is visible on the public site (published in the admin, not hidden). An entry that disappears from the list was withdrawn; a client keeps a route it already downloaded. A video published only for routes ([ADR 0176](../decisions/0176-videos-published-only-for-routes.md)) is never in `routes`: it is in `track_videos` while one of `tracks` rides it.
- **URLs** are absolute. Files of Scenic carry `?h=<first 12 hex digits of their SHA-256>`, so a changed file gets a new URL.
- **Example:** `web/scenic/test/fixtures/ride-catalog/catalog.example.json`, the answer for the test catalog in `web/scenic/test/fixtures/vangestel/`; Scenic's tests check that the worker answers exactly that.

## Optional continuous road

An eligible YouTube offer can carry `download.continuous` ([ADR 0226](../decisions/0226-video2gpx-continuous-road.md)). The absolute `url` ends with `/api/videos/<id>/road/<revision>/`. Append `road.gpx` or `playback.json`. The archive SHA-256 is `revision`. The two files have SHA-256 values `road` and `playback` respectively. The `sync` value identifies the corresponding camera track. All digests are lowercase hex.

`distance`, `ascent` and `missing` give road length, positive elevation gain and unfilmed distance in metres. The pairs in `gaps` use road metres, start inclusive and end exclusive. The playback file fixes the original movie seconds at the anchors of each filmed interval. Clients validate both files before selecting the revision. The original XML, timed GPX and movie download continue to work independently.

## Shape

```json
{
  "format": "ridrs-scenic-ride-catalog",
  "version": 1,
  "sources": { "<source id>": { "name": "…", "author": "…", "url": "…", "license": { "id": "CC-BY-NC-SA-4.0", "name": "…", "url": "…" } } },
  "routes": [ { … } ],
  "tracks": [ { … } ],
  "track_videos": [ { … } ]
}
```

A client reads `format` and `version` first and ignores a catalog of another format or a higher major version. Fields it does not know it ignores.

### `sources`

Who made the content and under which license, by source id. Every route names its source; a client shows these credits wherever it shows the route (LICENSING.md, section 6a). A source whose routes name their own author (YouTube: the channel) has no `author`.

### `routes[]`

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Scenic's id of the entry, unique and stable: `vg-<slug>` for Van Gestel, the video's id for YouTube. Routes are in the order of their ids. |
| `source` | string | Key of `sources`. |
| `title` | string | As the source names the route. |
| `page` | URL | The route's page at its source. |
| `author` | string, optional | Who made the route, where the source has no one author: a YouTube video's channel. |
| `country` | string, optional | ISO 3166-1 alpha-2. |
| `level` | string, optional | The source's difficulty as it writes it (`Easy`, `Moderate`, `Hard`). |
| `tour` | object, optional | `{ "name": string, "part": positive integer }` for a route that is a part of a tour. |
| `distance` | number | m along the route. |
| `ascent` | number | m climbed. |
| `duration` | number | s the video runs along the route. |
| `sparkline` | number[] | Elevations in m, evenly spaced from start to end, at least 2. |
| `climbs` | object[] | Categorised climbs in their order (ADR 0070): `category` (`HC`, `1`–`4`), `start`, `end` (m along the route), `gain` (m), `grade` (%), `summit` (m), `name` (optional). A YouTube route has only climbs the editors approved (ADR 0133); the names of its summits can come from OpenStreetMap (© OpenStreetMap contributors, ODbL). |
| `climbNames` | string, optional | `openstreetmap` where a name among the `climbs` comes from OpenStreetMap: a client that shows the names credits it (© OpenStreetMap contributors, ODbL). |
| `generated` | object, optional | The route's pictures made by AI (ADR 0133), each an optional URL: `hero`, 2400×1018 px, its subject on the right and a calm left side for words over it; `tile`, 800×450 px, for a card. They are not photos of the route, and the route's author did not make them: a client that shows one says so there. They are never repeated in `tile` below. |
| `tile` | URL, optional | The route's small picture for a card, about 800 px wide (or Scenic's uploaded preview image `api/images/<id>` for a YouTube video). |
| `overlay` | object[] | Files that improve the route's package (ADR 0094): `path` (as the package's entry it improves), `size` (bytes), `sha256` (hex), `url`. |
| `download` | object | The package with its video at its source: `url`, `format` (`incyclist-gpx-import`), `size` (bytes), `etag` (optional, as the source's server sends it), `kind` (optional: the kind of download, which picks the app's downloader, ADR 0105; `ride-package` where it is missing). A YouTube video's download is `kind: "youtube"`: `url` is Scenic's package without the video, `video` the YouTube id, `fps` the video's frame rate where Scenic knows it, and `size` an estimate of the video at 1080p over the ride's duration (8000 kbit/s, 12000 above 30 fps, or Scenic's bitrate where it is lower). Distance, ascent, duration and sparkline come from the synced track (one point per video second, with elevations; ascent counts ups of at least 3 m) where it has elevations, else from the route's profile. |

### `tracks[]`

Routes the editors uploaded as GPX in Scenic's admin (tab „Routen“), not tied to one video: a planned ride such as a marathon, ridden by its GPX (ADR 0153; plans/routen-mit-videos.md). The editors assign videos to stretches of it; the GPX, not a video, decides position and gradient. Added on 2026-12-07 without a new version: a client that does not know the field ignores it. Listed are the published routes whose GPX Scenic kept whole (uploaded or replaced since then) and that have heights, in the order of their ids; the field is always there, empty without such routes.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `track-<number>`, unique and stable. |
| `title` | string | As the editors name the route. |
| `description` | string, optional | The editors' description. |
| `distance` | number | m along the whole GPX. |
| `ascent` | number | m climbed over the whole GPX (ups of at least 3 m). |
| `sparkline` | number[] | 100 elevations in m, evenly spaced from start to end. |
| `climbs` | object[] | Categorised climbs (ADR 0070) as for `routes`, computed from the route's profile, without names. |
| `segments` | object[] | The route from 0 to `distance` in stretches, in order and without gaps: `from_m`, `to_m`, `video` (a `routes` or `track_videos` id, or `null` for a stretch without video), for a video `t_from_s` and `t_to_s` (its seconds at both ends), and `at` (`[lon, lat]` where the stretch starts, for projecting it onto the GPX exactly; the m are scaled from the editors' line). An assigned video that is not among `routes` or `track_videos`, or has no seconds at both ends, is a stretch without video; neighbouring ones are one. |
| `videos` | number | Different videos among `segments`. |
| `video_share` | number | Share of `distance` with a video, 0 to 1. |
| `attribution` | string, optional | The GPX's own `<metadata><desc>`: where its line and heights come from. A client that shows the route shows it with the route's details. |
| `download` | object | The GPX: `kind` `ridrs-route`, `url` (`api/tracks/<number>/route.gpx?h=…`), `format` `gpx`, `size` (bytes), `sha256` (hex). Optional `terrain` (added on 2026-12-10 without a new version): the terrain around the route ([ridrs-route-terrain-v1](ridrs-route-terrain-v1.md), ADR 0163), downloaded with the GPX as `terrain.pmtiles` beside it: `url` (`api/tracks/<number>/terrain.pmtiles?h=…`, also served from a byte on), `format` `ridrs-route-terrain`, `size` (bytes), `sha256` (hex), `zooms` (coarse to fine) and `attribution` (its sources' attributions, joined by ` · `; a client shows them with the route). |

### `track_videos[]`

Videos the editors published only for routes ([ADR 0176](../decisions/0176-videos-published-only-for-routes.md)): they play along the stretches of `tracks` they are assigned to and are no routes of their own. Each has the shape of a `routes` entry and is listed only while one of `tracks` names it in its `segments`, in the order of their ids. Added on 2026-12-12 without a new version, always there (empty without such videos): a client that does not know the field sees their stretches as stretches without video. A client downloads them with the route that rides them and lists them nowhere as routes of their own.
