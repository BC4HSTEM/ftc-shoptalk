-- PARTY commits pushed by the season repo's GitHub Action: the "dev" side of the notebook.
CREATE TABLE commits (
  sha          TEXT PRIMARY KEY,           -- a commit synced to several branches is stored once, first branch wins
  repo         TEXT NOT NULL,
  branch       TEXT NOT NULL,
  robot_id     TEXT,                       -- NULL for shared branches such as main
  subsystem_id TEXT,                       -- from the scope, e.g. R(intake): ...; NULL if it names no subsystem
  area         TEXT NOT NULL,              -- the scope exactly as written
  step_id      TEXT NOT NULL,
  summary      TEXT NOT NULL,
  sections     TEXT NOT NULL DEFAULT '{}', -- JSON: problem, did, result, next, rootCause
  author       TEXT NOT NULL,
  committed_at TEXT NOT NULL,
  session_date TEXT NOT NULL,
  season       TEXT NOT NULL,
  url          TEXT,
  received_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX commits_session ON commits (season, session_date, robot_id);

-- Every entry is filed under a season (FTC seasons run September to August) and a track:
-- build (hardware) or dev (code). Phone captures are build notes unless marked otherwise.
ALTER TABLE captures ADD COLUMN season TEXT;
ALTER TABLE captures ADD COLUMN track TEXT NOT NULL DEFAULT 'build';
UPDATE captures SET season =
  CASE WHEN CAST(substr(session_date, 6, 2) AS INTEGER) >= 9
       THEN substr(session_date, 1, 4) || '-' || (CAST(substr(session_date, 1, 4) AS INTEGER) + 1)
       ELSE (CAST(substr(session_date, 1, 4) AS INTEGER) - 1) || '-' || substr(session_date, 1, 4) END;
CREATE INDEX captures_season ON captures (season, session_date, robot_id);
