-- Alumni (docs/alumni.md): former team members add themselves at /alumni with the alumni code, set their own PIN, and
-- list where they went: several schools, jobs, hobbies and more. Kept apart from the roster and team sessions, so an
-- alumni sign-in never opens anything of the current team's.

CREATE TABLE alumni (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,                     -- how they want to be listed
  grad_year  INTEGER,                           -- year they finished high school
  team_years TEXT,                              -- e.g. "2019-2023"
  team_roles TEXT,                              -- what they did on the team
  message    TEXT,                              -- a note to the current team
  -- SHA-256 of "alumni:<id>:<PIN>": salted with the id, so two people's hashes never match.
  pin_hash   TEXT,
  status     TEXT NOT NULL DEFAULT 'pending',   -- pending (a mentor hasn't looked yet) | shown | hidden
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX alumni_name ON alumni (name COLLATE NOCASE);

-- Any number of each kind: two colleges, three jobs, five hobbies.
CREATE TABLE alumni_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  alumni_id  INTEGER NOT NULL REFERENCES alumni (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,                     -- school | work | hobby | volunteer | award | other
  title      TEXT NOT NULL,                     -- "Mechanical engineering", "Software engineer", "Rock climbing"
  place      TEXT,                              -- "WVU", "Acme Corp"
  start_year INTEGER,
  end_year   INTEGER,                           -- null with a start year: still there
  detail     TEXT,
  url        TEXT,                              -- optional https link
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX alumni_items_person ON alumni_items (alumni_id, kind);

-- An alumni sign-in on a browser. Only a hash of the cookie is stored, as for team sessions.
CREATE TABLE alumni_sessions (
  token_hash TEXT PRIMARY KEY,
  alumni_id  INTEGER NOT NULL REFERENCES alumni (id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
