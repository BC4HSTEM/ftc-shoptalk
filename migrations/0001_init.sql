-- One row per capture sent from a phone (voice note, photos, or typed text).
CREATE TABLE captures (
  id           TEXT PRIMARY KEY,           -- generated on the phone, so offline retries never duplicate
  robot_id     TEXT NOT NULL,
  subsystem_id TEXT,
  step_id      TEXT NOT NULL,              -- process step, e.g. "rapid-prototype"
  author       TEXT NOT NULL,
  captured_at  TEXT NOT NULL,              -- ISO time on the phone
  received_at  TEXT NOT NULL DEFAULT (datetime('now')),
  session_date TEXT NOT NULL,              -- practice day in the team time zone (YYYY-MM-DD)
  transcript   TEXT,
  sections     TEXT,                       -- JSON: prompt id -> text, after summarizing
  media        TEXT NOT NULL DEFAULT '[]', -- JSON array of stored photo keys
  status       TEXT NOT NULL DEFAULT 'received'  -- received | transcribed | summarized | delivered
);
CREATE INDEX captures_session ON captures (session_date, robot_id);

-- What each delivery plug-in has already sent, so re-running the digest never posts twice.
CREATE TABLE deliveries (
  session_date TEXT NOT NULL,
  robot_id     TEXT NOT NULL,
  plugin       TEXT NOT NULL,
  item_id      TEXT NOT NULL,             -- capture id or commit SHA
  delivered_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (plugin, item_id)
);
