-- An alumnus's own picture (docs/alumni.md), stored in R2 (MEDIA) under alumni/<id>/.
-- Like every photo the team shows students, a new or changed picture waits for a mentor: photo_ok = 1 once approved.
ALTER TABLE alumni ADD COLUMN photo_key TEXT;
ALTER TABLE alumni ADD COLUMN photo_type TEXT;
ALTER TABLE alumni ADD COLUMN photo_ok INTEGER NOT NULL DEFAULT 0;
