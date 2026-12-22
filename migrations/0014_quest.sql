-- ShopTalk Quest (docs/quest.md): coding challenges worked the PARTY way. Rules in src/shared/quest.ts.

-- A run of challenges a mentor lines up for one robot, e.g. transfer → shooter → turret.
CREATE TABLE quest_series (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  robot_id   TEXT NOT NULL,
  title      TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE quests (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kind         TEXT NOT NULL,                  -- team | self
  status       TEXT NOT NULL,                  -- self | proposed | open | declined | done | archived
  robot_id     TEXT NOT NULL,
  title        TEXT NOT NULL,
  slug         TEXT NOT NULL,                  -- branch word, from the title; never a name (the repo is public)
  problem      TEXT NOT NULL,                  -- P: Pinpoint the Problem, in plain words
  plan         TEXT,                           -- A: Analyze & Brainstorm notes
  done_when    TEXT NOT NULL,                  -- what counts as done, for the tester
  owner_id     INTEGER REFERENCES roster (id), -- the student who proposed it or owns the self challenge; NULL: a mentor posted it
  series_id    INTEGER REFERENCES quest_series (id),
  series_order INTEGER,
  deadline     TEXT,                           -- optional YYYY-MM-DD; not shown while deadlines are off
  review_note  TEXT,                           -- a mentor's note when approving or declining
  approved_at  TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Slugs are unique per robot, so branch names never collide.
CREATE UNIQUE INDEX quests_slug ON quests (robot_id, slug);
CREATE INDEX quests_status ON quests (status, robot_id);

-- A piece of a quest one coder does on its own branch.
CREATE TABLE quest_tasks (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  quest_id   INTEGER NOT NULL REFERENCES quests (id),
  title      TEXT NOT NULL,
  slug       TEXT NOT NULL,
  details    TEXT,
  files      TEXT NOT NULL DEFAULT '[]',       -- JSON: repo paths it expects to change, to spot two tasks on one file
  coder_id   INTEGER REFERENCES roster (id),
  status     TEXT NOT NULL DEFAULT 'open',     -- open | claimed | review | done
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX quest_tasks_slug ON quest_tasks (quest_id, slug);

-- Who accepted a quest, in which role (coder, tester, reviewer, media). One person can hold several roles.
CREATE TABLE quest_members (
  quest_id  INTEGER NOT NULL REFERENCES quests (id),
  person_id INTEGER NOT NULL REFERENCES roster (id),
  role      TEXT NOT NULL,
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (quest_id, person_id, role)
);
CREATE INDEX quest_members_person ON quest_members (person_id);
