-- Milestone 3: sign-in. A phone joins the team once with the join code; each capture names a roster person.

-- Who can be picked as the author of a capture. First names or nicknames only: no emails, no surnames.
-- Kept in the database (managed at /admin/roster), never in git, so student names stay out of the public repo.
CREATE TABLE roster (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT 'student',   -- student | mentor
  active     INTEGER NOT NULL DEFAULT 1,        -- 0 hides the name without losing old captures
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX roster_name ON roster (name COLLATE NOCASE);

-- One row per phone that has joined. Only a SHA-256 hash of the cookie is stored, so reading the
-- database never reveals a usable session.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  label        TEXT,                            -- browser description, so mentors can spot a lost phone
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen    TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at   TEXT NOT NULL,                   -- ISO time
  mentor_until TEXT                             -- ISO time the mentor PIN unlock ends, or NULL
);

-- Wrong join codes / PINs per IP address, counted in a fixed window, so codes can't be guessed.
CREATE TABLE login_attempts (
  ip           TEXT NOT NULL,
  kind         TEXT NOT NULL,                   -- join | pin
  window_start INTEGER NOT NULL,                -- unix seconds
  count        INTEGER NOT NULL,
  PRIMARY KEY (ip, kind)
);

ALTER TABLE captures ADD COLUMN author_id INTEGER REFERENCES roster (id);
