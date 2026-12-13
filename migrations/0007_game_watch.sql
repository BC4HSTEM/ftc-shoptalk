-- Game Watch: the documents on the game publisher's resources page, and every change seen to them.

-- The latest version seen of each document (manual, manual sections, team updates).
CREATE TABLE game_items (
  path        TEXT PRIMARY KEY,           -- e.g. /ftc/game/manual-11
  url         TEXT NOT NULL,
  title       TEXT NOT NULL,
  grp         TEXT NOT NULL,              -- the page's row label, e.g. "Manual Sections"
  version     TEXT NOT NULL,              -- e.g. TU13
  updated     TEXT,                       -- YYYY-MM-DD from the page
  first_seen  TEXT NOT NULL
);

-- Something new or changed since the check before. Never written on the first check (that is the baseline).
CREATE TABLE game_changes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  path         TEXT NOT NULL,
  url          TEXT NOT NULL,
  title        TEXT NOT NULL,
  grp          TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('new', 'updated')),
  old_version  TEXT,
  new_version  TEXT NOT NULL,
  updated      TEXT,
  found_at     TEXT NOT NULL
);
CREATE INDEX game_changes_found ON game_changes (found_at);

-- The last check, so the app can say "checked 20 minutes ago" or show what went wrong.
CREATE TABLE game_watch_state (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  checked_at  TEXT NOT NULL,
  ok          INTEGER NOT NULL,
  error       TEXT,
  item_count  INTEGER NOT NULL DEFAULT 0
);
