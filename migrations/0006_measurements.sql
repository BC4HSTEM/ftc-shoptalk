-- Measurements for the notebook: a mechanism's numbers (roller gap, spin-up time, arm length) and the team's
-- field build (element heights and positions checked against the game manual).
CREATE TABLE measurements (
  id           TEXT PRIMARY KEY,        -- made on the phone, so retries never duplicate
  season       TEXT NOT NULL,
  kind         TEXT NOT NULL,           -- mechanism | field
  robot_id     TEXT,                    -- mechanism measurements only
  subsystem_id TEXT,                    -- mechanism measurements only
  element      TEXT,                    -- field measurements: e.g. "hive", "flower"
  what         TEXT NOT NULL,           -- e.g. "roller gap", "height to top"
  value        REAL NOT NULL,
  unit         TEXT NOT NULL,
  target       REAL,                    -- the number it should be (requirement, manual or drawing), optional
  tolerance    REAL,                    -- allowed difference from target, same unit
  method       TEXT,                    -- how it was measured: calipers, tape, 10 timed runs...
  source       TEXT,                    -- where the target comes from, e.g. "Game manual 9.3"
  step_id      TEXT,                    -- usually P (requirement) or T (test result)
  note         TEXT,
  author       TEXT NOT NULL,
  author_id    INTEGER REFERENCES roster (id),
  measured_at  TEXT NOT NULL,
  session_date TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX measurements_season ON measurements (season, kind, robot_id, subsystem_id);
CREATE INDEX measurements_session ON measurements (season, session_date);
