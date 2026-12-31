-- FLL Challenge: a note can name the robot-game missions it is about (ids from the team's mission list, docs/fll.md).
ALTER TABLE captures ADD COLUMN missions TEXT NOT NULL DEFAULT '[]';
