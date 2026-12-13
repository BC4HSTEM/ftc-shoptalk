-- Milestone 2: fields sent by the capture screen.
ALTER TABLE captures ADD COLUMN note TEXT;
ALTER TABLE captures ADD COLUMN has_audio INTEGER NOT NULL DEFAULT 0;
ALTER TABLE captures ADD COLUMN photo_count INTEGER NOT NULL DEFAULT 0;
