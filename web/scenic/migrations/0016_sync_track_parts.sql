-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Shared by the active track and its undo history. Replacing a track keeps old parts readable.
CREATE TABLE sync_track_part (
  hash TEXT NOT NULL,
  part INTEGER NOT NULL,
  json TEXT NOT NULL,
  PRIMARY KEY (hash, part)
) WITHOUT ROWID;
