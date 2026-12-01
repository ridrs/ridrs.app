-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Climbs of the YouTube routes (ridrs_app ADR 0133, src/climbs.js), computed and approved in the admin, per video. The rides of
-- Van Gestel keep theirs in ride_package.climbs. The import never writes these tables. No foreign key to video: the import
-- deletes videos that left the export, and one that comes back keeps its climbs and names (as manual_field).

-- A video without a row was never computed; one with a row and no climbs has none.
CREATE TABLE climb_set (
  video_id     TEXT PRIMARY KEY,
  source_hash  TEXT NOT NULL,     -- the heights they were computed from (climbSource); another one now = outdated, not public
  status       TEXT NOT NULL,     -- proposed | approved; only approved climbs are public
  computed_at  TEXT NOT NULL,
  approved_by  TEXT,
  approved_at  TEXT
);

CREATE TABLE climb (
  video_id     TEXT NOT NULL REFERENCES climb_set ON DELETE CASCADE,
  seq          INTEGER NOT NULL,  -- order along the route, from 1
  category     TEXT NOT NULL,     -- HC | 1 | 2 | 3 | 4 (ADR 0070)
  start_m      INTEGER NOT NULL,  -- m along the profile
  end_m        INTEGER NOT NULL,
  gain_m       INTEGER NOT NULL,
  grade        REAL NOT NULL,     -- average, in %
  summit_m     INTEGER NOT NULL,  -- m above sea level
  lat          REAL,              -- the summit on the route's line; null without a line
  lon          REAL,
  name         TEXT,
  name_source  TEXT,              -- osm | manual
  name_status  TEXT,              -- proposed | approved (approved without a name: deliberately none)
  osm_ref      TEXT,
  PRIMARY KEY (video_id, seq)
);
