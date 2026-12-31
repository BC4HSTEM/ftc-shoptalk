-- Teams: one ShopTalk for a whole program (several FLL teams and an FTC team), each with its own roster, notes and settings.
-- The team set up in shoptalk.config.json is "home": its settings stay in that file. Every other team's settings are a
-- JSON document in teams.config, edited in the app's team editor (never by hand), and checked like the file is.

CREATE TABLE teams (
  id         TEXT PRIMARY KEY,                  -- lowercase words and dashes, e.g. "fll-glow-getters"; used in links
  name       TEXT NOT NULL,
  program    TEXT NOT NULL DEFAULT 'FTC',       -- FTC | FLL | ...
  config     TEXT,                              -- JSON team config; NULL for "home" (shoptalk.config.json)
  logo_key   TEXT,                              -- R2 (MEDIA) teams/<id>/logo; the ShopTalk logo stays as well
  logo_type  TEXT,
  active     INTEGER NOT NULL DEFAULT 1,        -- 0 hides the team from the picker without losing its notes
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO teams (id, name) VALUES ('home', 'Home team');

-- Everything a team owns (a teams.id). Rows from before teams belong to "home". SQLite can't add a column with both a
-- default and REFERENCES, so the link is kept by the Worker.
ALTER TABLE roster ADD COLUMN team_id TEXT NOT NULL DEFAULT 'home';
ALTER TABLE sessions ADD COLUMN team_id TEXT NOT NULL DEFAULT 'home';
ALTER TABLE captures ADD COLUMN team_id TEXT NOT NULL DEFAULT 'home';
ALTER TABLE measurements ADD COLUMN team_id TEXT NOT NULL DEFAULT 'home';
ALTER TABLE commits ADD COLUMN team_id TEXT NOT NULL DEFAULT 'home';
ALTER TABLE quests ADD COLUMN team_id TEXT NOT NULL DEFAULT 'home';
ALTER TABLE quest_series ADD COLUMN team_id TEXT NOT NULL DEFAULT 'home';

CREATE INDEX roster_team ON roster (team_id, active);
CREATE INDEX captures_team ON captures (team_id, season, session_date);
CREATE INDEX measurements_team ON measurements (team_id, season);
CREATE INDEX commits_team ON commits (team_id, season);
CREATE INDEX quests_team ON quests (team_id, status);

-- Two teams may each have a "Sam": names are unique within a team.
DROP INDEX roster_name;
CREATE UNIQUE INDEX roster_team_name ON roster (team_id, name COLLATE NOCASE);

-- Team settings (such as the starting PIN's hash) are kept per team.
CREATE TABLE team_values (
  team_id TEXT NOT NULL REFERENCES teams (id),
  key     TEXT NOT NULL,
  value   TEXT NOT NULL,
  PRIMARY KEY (team_id, key)
);
INSERT INTO team_values (team_id, key, value) SELECT 'home', key, value FROM team_settings;
DROP TABLE team_settings;
