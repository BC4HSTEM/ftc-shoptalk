-- Team member profiles (docs/team.md): a current team member edits their own with their personal PIN; the team sees
-- them on /team once a mentor shows them. Names stay on the roster (first names only), set by mentors.
CREATE TABLE member_profiles (
  roster_id    INTEGER PRIMARY KEY REFERENCES roster (id) ON DELETE CASCADE,
  team_role    TEXT,                             -- what they do on the team
  seasons      TEXT NOT NULL DEFAULT '[]',       -- JSON list of FTC season ids
  fll_years    TEXT,
  future_plans TEXT,                             -- no school names or other locating details while they're students
  photo_key    TEXT,                             -- R2 (MEDIA) under members/<roster id>/
  photo_type   TEXT,
  photo_ok     INTEGER NOT NULL DEFAULT 0,       -- 1 once a mentor approved the current picture
  status       TEXT NOT NULL DEFAULT 'pending',  -- pending | shown | hidden
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Interests and hobbies, as many as they like.
CREATE TABLE member_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  roster_id  INTEGER NOT NULL REFERENCES roster (id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  detail     TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX member_items_person ON member_items (roster_id);

-- When someone leaves the team (graduated, moved away…), a mentor moves them to alumni.
ALTER TABLE roster ADD COLUMN left_at TEXT;
ALTER TABLE roster ADD COLUMN left_reason TEXT;      -- graduated | moved | other
ALTER TABLE roster ADD COLUMN alumni_id INTEGER;     -- the alumni entry made for them
