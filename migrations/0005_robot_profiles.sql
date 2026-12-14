-- Robot profiles (robot-profiles/<robot>.json from the season repo, written by the Robot Workbench),
-- pushed by the GitHub Action. They give each robot's mechanism list and the "Mechanism details" pages.
CREATE TABLE robot_profiles (
  robot_id   TEXT PRIMARY KEY,
  season     TEXT NOT NULL,
  branch     TEXT NOT NULL,       -- bots/<robot>/main is trusted over copies on other branches
  sha        TEXT,
  profile    TEXT NOT NULL,       -- the JSON file as written
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
