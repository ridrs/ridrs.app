-- SPDX-License-Identifier: AGPL-3.0-or-later
-- The terrain around a route (ridrs_app ADR 0163, docs/formats/ridrs-route-terrain-v1.md): video2gpx route-terrain makes it from the
-- route's GPX, the route editor uploads it, the app downloads it with the GPX (src/tracks.js). It belongs to the GPX it was made for.
ALTER TABLE track ADD COLUMN terrain_key TEXT;         -- R2 key in the IMAGES bucket: terrain/<track id>-<time>.pmtiles
ALTER TABLE track ADD COLUMN terrain_sha256 TEXT;
ALTER TABLE track ADD COLUMN terrain_bytes INTEGER;
ALTER TABLE track ADD COLUMN terrain_zooms TEXT;       -- JSON: the zooms of the file, coarse to fine
ALTER TABLE track ADD COLUMN terrain_attribution TEXT; -- the attributions of its sources, joined by " · "
