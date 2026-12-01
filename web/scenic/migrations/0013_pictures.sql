-- SPDX-License-Identifier: AGPL-3.0-or-later
-- AI pictures (ridrs_app ADR 0133, src/pictures.js). Each role has its own main picture (is_primary per video and role): preview is
-- the uploaded picture as before; hero (21:9) and tile (16:9) are AI-made, with rights ai_generated and kind generated.
ALTER TABLE video_image ADD COLUMN role TEXT NOT NULL DEFAULT 'preview';  -- preview | tile | hero
ALTER TABLE video_image ADD COLUMN prompt TEXT;                           -- what the picture was made from, as sent
ALTER TABLE video_image ADD COLUMN prompt_version INTEGER;                -- version of the rules around it (src/pictures.js)
ALTER TABLE video_image ADD COLUMN model TEXT;
ALTER TABLE video_image ADD COLUMN generated_at TEXT;

-- Every paid call, written before it is sent: the daily limit counts failures and double clicks too. A saved picture takes its
-- prompt and model from here, never from the browser.
CREATE TABLE picture_call (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id        TEXT NOT NULL,
  kind            TEXT NOT NULL,   -- prompt | hero
  model           TEXT NOT NULL,
  prompt          TEXT,            -- hero only
  prompt_version  INTEGER NOT NULL,
  who             TEXT NOT NULL,
  at              TEXT NOT NULL    -- UTC; the limit's day is its first 10 characters
);
CREATE INDEX picture_call_at ON picture_call(at);
