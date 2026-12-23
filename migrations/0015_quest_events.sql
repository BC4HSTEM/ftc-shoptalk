-- ShopTalk Quest Q2 (docs/quest.md): what GitHub saw happen on a quest's branches, sent by the season repo's
-- GitHub Action. A pull request opened from a task branch moves the task to review; merged, to done.
CREATE TABLE quest_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  quest_id   INTEGER NOT NULL REFERENCES quests (id),
  task_id    INTEGER REFERENCES quest_tasks (id),  -- NULL: the quest branch or side quest branch itself
  event      TEXT NOT NULL,                        -- push | pr | review | checks
  action     TEXT,                                 -- pr: opened | reopened | ready_for_review | closed
  state      TEXT,                                 -- review: approved | changes_requested | commented; checks: success | failure | ...
  merged     INTEGER,                              -- pr closed: 1 merged, 0 closed without merging
  pr_number  INTEGER,
  commits    INTEGER,                              -- push: how many commits
  created    INTEGER,                              -- push: 1 when this push made the branch
  branch     TEXT NOT NULL,
  base       TEXT,
  login      TEXT,                                 -- GitHub login of whoever did it (already public on GitHub)
  url        TEXT,
  sha        TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX quest_events_quest ON quest_events (quest_id, id);
