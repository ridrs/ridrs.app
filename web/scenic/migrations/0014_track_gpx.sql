-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Routes as rides of the ridrs app (ridrs_app plans/routen-mit-videos.md, phase 1; ADR 0153): the uploaded GPX is kept whole in R2, because
-- `line` is simplified to at most 4000 points and `profile` to 1000, too coarse for the gradient of a ride. The ride catalog lists
-- published routes with a kept GPX (src/tracks.js catalogTracks).
ALTER TABLE track ADD COLUMN gpx_key TEXT;        -- R2 key in the IMAGES bucket: tracks/<sha256>.gpx (content-addressed)
ALTER TABLE track ADD COLUMN gpx_sha256 TEXT;
ALTER TABLE track ADD COLUMN gpx_bytes INTEGER;
ALTER TABLE track ADD COLUMN ascent_m REAL;       -- m climbed over the full GPX (3 m hysteresis), not over the 1000-point profile
ALTER TABLE track ADD COLUMN gpx_desc TEXT;       -- the GPX's <metadata><desc>: where the line and the heights come from (credits)
