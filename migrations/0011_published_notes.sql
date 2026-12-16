-- A mentor publishes a capture to the team website. Only published captures (and their photos) are public.
ALTER TABLE captures ADD COLUMN published_at TEXT;
CREATE INDEX captures_published ON captures (published_at);
