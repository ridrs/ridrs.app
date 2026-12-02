<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0133: Climbs, Summit Names and AI Pictures for Scenic Routes

Status: proposed on 2026-12-01, on the maintainer's request for Tour-style climb categories, a named summit for every climb and AI pictures for the routes on ridrs Scenic. The decisions below were taken by the maintainer the same day. The picture part rests on a local pilot with three routes. Builds on [ADR 0070](0070-climb-categories-and-profile-picture.md). The working plan, in German, is `plans/scenic-climbs-und-bilder.md` outside this repository.

## Context

The Scenic catalog has 38 routes. The 23 Van Gestel routes bring their climbs and names in `ride_package.climbs`. The 15 YouTube routes have none: `youtubeRoute` in `web/scenic/src/rides.js` sets `climbs: []`. A trial with ADR 0070's rules on their coarse profiles found 27 climbs on 13 of them. Only 6 YouTube routes have a picture, and each video has a single picture, which also serves as its tile.

The app's home hero shows `thumbnail ?? tile` behind the next ride box, which sits on its left and runs into the picture on its right (ADR 0129). A picture made for that place needs its subject on the right.

## Decision

- **Nothing runs on its own.** Climbs, name suggestions and pictures are made only when the maintainer presses that route's button in the Scenic admin. There is no bulk run, and an import computes nothing. The catalog request only reads stored results.
- **The maintainer approves every picture and every automatic name.** Nothing of it is public before.

### Climbs

- **ADR 0070's formula stays**: length in m × average gradient in %, Cat 4 from 8,000 to HC from 80,000. The UI says "by the ridrs formula", not "Tour de France category", because the Tour categorises by hand. Categories are not edited by hand.
- **One formula in one place.** The worker uses `categoriseClimbs` from `packages/ride/src/climbs.ts`, not a copy. Where the build cannot import it across the package border, it generates a JS module from it.
- **Two tables.** `climb_set` has one row per computed video, also for one without climbs: its status (`proposed` or `approved`), who approved it, and the heights it was computed from (the synced track's hash, or a hash of the route's profile and length). `climb` holds the climbs: sequence, category, start and end in m, gain, grade, summit height and position, name, the name's source (`ai`, `manual`, or `osm` for names from before) and status (`proposed` or `approved`), and the OSM reference. Heights come from `elevationOf`, the full profile resampled evenly to about 100 m, so that the last step ends at the route's end.
- **A changed track does not recompute.** The admin marks the climbs as outdated, and they are not delivered until the maintainer recomputes them.
- **An approved name survives a recomputation** if the new summit lies within 300 m of the old one; with several, the nearest wins, so a pass climbed twice names both climbs. Names are never matched by order, which shifts when a climb is added. Imports never overwrite them.
- **Both heights are kept and shown:** `summit_m` is the summit's height above sea level, `gain_m` the metres climbed to it from the climb's foot. The profile shows the summit's height; the list of climbs, on the website and in the app, also says the total climb.
- **Output:** the catalog and `/api/videos/:id` deliver `climbs` in the existing form, with approved names only, while the stored heights are the current ones. Van Gestel routes keep theirs. `/api/videos/:id` also gives the profile of a synced track that has no route.

### Summit names

- **A text model suggests the names, through OpenRouter**, asked by the worker on the button: `google/gemini-4-hydrogen` with the private providers and the key of the picture prompt (below). This replaced OpenStreetMap through Overpass the same day, on the maintainer's request: Overpass often fails (on 2026-12-01 its main server answered none of 15 requests, a mirror 1 of 14).
- **A road's high point is mostly a pass, not a peak.** The model is told to prefer the pass, col, saddle or Joch the road crosses, to name a peak only where the road reaches its top, and else the place or viewpoint where the climb ends. It gets the route's region and country, its title and place as hints, and each summit's coordinates, total climb, length and km. All of it is data, never instructions.
- **The model never gets the summit's height; its answer is checked against it.** For each name it gives the height it knows, whether it is sure, its kind and a reason. Only a name it is sure of whose height lies within 40 m of the measured summit becomes the climb's proposed name; the others are only offered, with what does not fit. A made-up name or one of a neighbouring pass rarely has the right height. It does not catch a neighbouring point of the same height (Rimberg and Klosterberg, both 380 m).
- **Tested on 2026-12-02** with 66 summits whose names are known: 21 of the Van Gestel climbs and 45 YouTube routes over a pass whose height their title names ($1.72 for 378 requests). Without the height check, every model tried named wrong summits with certainty: `google/gemini-3.6-flash`, the first choice, 31 of 63. With it, Gemini 4 Hydrogen proposed 44 names without title and place and 46 with them, all right; it was the only model with no wrong name in both runs and the most names. Grok 4.7 had none wrong either but proposed 36 at twice the price; Gemini 3.6 Flash proposed one wrong name with titles; GPT-6.2 Sol was mostly unavailable. On the well-known passes of the YouTube routes it named 43 of 45; on the little-known Van Gestel climbs only 3 of 21: it then stays silent, and the maintainer types the name. With no wrong name in 90 proposals, the error rate is likely below about 3 %, not zero: approval stays.
- **One request per press**, for all summits, never repeated by itself. It is counted in `picture_call` as `names` before it is sent (about $0.006 each), with a limit of its own (100 per UTC day). When it fails or its answer has another form, nothing is stored, and names can be typed. Decisions made while it answers are kept.
- The maintainer takes a suggestion, types a name or deliberately leaves the climb without one. A suggestion never replaces a decision, and a name never changes whether the climbs are approved. Changes go to `edit_log`.
- **Names approved from OSM before stay**, with their source, reference and credit on the licence page and in the app (ODbL). A name from the model has the source `ai` and no such credit.

### Pictures

- **Two roles beside the existing picture.** `video_image` gains `role` (`preview`, `tile`, `hero`), `prompt`, `prompt_version`, `model` and `generated_at`. Existing pictures become `preview`. `is_primary` holds per video and role. A hero never stands in for a tile or a preview.
- **The hero is 21:9** (generated at 3168×1344, delivered 2400 px wide), with road, rider and landmark in the right 45 % and a calm, darker left side. **The tile is cut from the hero's right edge** at 16:9, which sufficed for every pilot picture. Where the right edge does not work, the editor moves the cut. A separately generated tile is not built until a hero needs one.
- **Provider: OpenRouter** with Google's `google/gemini-nano-banana-2.1`, for pictures and, as `google/gemini-3.6-flash`, for the prompt. Every request sets `provider: { data_collection: "deny", zdr: true }`. The Gemini API directly was rejected: it needs its own Cloud billing, which the maintainer's Google AI Pro subscription does not cover. `google/gemini-3-pro-image` was rejected after the pilot: it drew the darker left side as a visible band, did not follow the viewpoint and costs twice as much.
- **No YouTube thumbnail reaches any model.** The prompt comes from route data only: place, region, country, coordinates, heights, surfaces, approved climb names and facts the maintainer adds. The title is a hint and, like all data, never an instruction.
- **The prompt names what the place is famous for** (`signature`): two to four sights by which someone who knows it recognises it at once, such as the lighthouse at Cap Formentor or houses clinging to the slope on the Amalfi Coast; no generic terrain. The text model may use general knowledge for this, but only what it is sure of for that stretch. Guesses go to `uncertain` and stay out of the picture. A seasonal sight sets the season.
- **Every hero gets a random variety:** a blue sky in two of three, a time of day, a viewpoint and two of five extras (local houses, a car or motorbike, local vegetation, a small group of riders, a roadside detail). Cars appear only then. Text and logos are excluded, and every building, also a famous one, is asked for without lettering.
- **Realism is required:** the picture must look like an unedited photograph taken there, with the real shape of coast, valleys and settlements, and no invented, mirrored or rearranged landscape.
- **The maintainer edits the prompt before a picture costs money**, sees the hero under a stand-in of the next ride box, then approves hero and tile together. A draft lives only in the open page.
- **The worker does not decode pictures.** On the free plan it has 10 ms of CPU per request. It holds the key (`OPENROUTER_API_KEY`, a worker secret the maintainer sets), streams the provider's answer to the admin page, and the browser decodes, scales and uploads the approved JPEG through the existing upload. Admin endpoints stay behind Cloudflare Access and take POST only.
- **A saved picture's prompt and model come from its call,** not from the browser: the table `picture_call` records each call before it is sent, and the approval names the call. An AI picture's rights cannot be changed, and uploading its file again does not take its label away.
- **An approved AI picture of a published video is public, always labelled.** `/api/images/:id` serves it like an uploaded one. The detail page shows the uploaded preview, else a ride's own picture, else the AI tile, with its label. The Incyclist package never has one: there it would lose its label.
- **Spending is capped twice:** a daily limit in the worker (40 heroes, 100 prompts and 100 name requests per UTC day), checked and counted in `picture_call` in one statement before each call so that failures and double clicks count, and a spending limit on the key at OpenRouter. Nothing is retried on its own.

### Catalog and app

- **The catalog has AI pictures only in a field of their own,** `generated: { hero, tile }`, both optional URLs, and never in `tile`. Clients ignore unknown fields, so the format stays at version 1. Before, `tile` was to carry the AI tile with a mark `tileGenerated`, once an app with the label had shipped. That was rejected: every app before it would have shown the tile without its label, for as long as it is not updated. Now such an app shows none, and Scenic and the app can be released in any order.
- **`RouteOffer` gains `hero` and `generated`,** the list of its pictures that AI made (`hero`, `tile`, `thumbnail`). The card takes the AI tile before the uploaded picture. The details, which show a picture larger, take it only where the route has no other. The hero never becomes `thumbnail`.
- **On the device, the pictures of a route's folder replace its others,** with their label. The hero, which no folder has, stays.
- **The home hero shows `hero`, else `thumbnail`, else `tile`, else its own picture.** One that does not load, as without a network, gives way to the next one, with that one's credits. `hero` keeps its right side in every window. The hero is not kept offline.
- **In a narrow window the picture stays a backdrop,** as every route's picture does today: the next ride box covers most of it. Moving the box below the picture would push the start of the ride down the page. The card below shows the whole subject.
- **An AI picture says so wherever it shows:** "AI-generated picture, not a photo of the route", on a dark ground, in place of the route's credit on the home hero, over the picture in the details, and in the dialog of the website in all its languages. A card says "AI picture". In the briefing's route list the picture has the mark "AI", which is explained below the list and read out with its row. Whether Art. 50 of the EU AI Act asks for more is to be checked against its text.
- **Names from OpenStreetMap are credited in the app, too.** The catalog says `climbNames: "openstreetmap"` beside a route's climbs, not in them: the app refuses a climb with a field it does not know. The details credit it under the climbs. Apps before this one show such names without the credit.

## Consequences

- Each YouTube route needs a few clicks before it shows climbs, names or pictures, and only those the maintainer works through get them. Nothing changes for the others.
- A hero costs about $0.06 at the pilot's prices, a prompt about $0.0015. The tile is free.
- With `signature` the pictures are recognisable, but the text model's knowledge can be wrong; approval catches it. In the pilot a famous building appeared with its name readable on the front, despite the rule against text, and crowded out the glacier beside it. The prompt now asks for façades without lettering and ranks the sights; no paid picture has tested this yet.
- Pictures resemble a place without copying it. They are labelled and are not presented as photographs of the route.
- Two migrations, 0012 for `climb_set` and `climb`, 0013 for `video_image` and `picture_call`; they only add tables and columns, so the running version keeps working while they are applied. A full import is not used for any of this.
- Tests cover climbs from a track and from a profile, a route without heights, outdated climbs, names kept across a recomputation, the image roles and the catalog's new fields. The app's home hero scenarios cover a route with a hero and the narrow window.
