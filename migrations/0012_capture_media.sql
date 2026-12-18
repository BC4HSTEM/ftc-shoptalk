-- Each photo and video of a capture, with its own mentor approval. Only approved media of a published note
-- is public (team website, Canva). Videos never go to Canva. This table replaces captures.media.
CREATE TABLE capture_media (
  capture_id   TEXT NOT NULL REFERENCES captures(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('photo', 'video')),
  n            INTEGER NOT NULL,
  key          TEXT NOT NULL,
  content_type TEXT NOT NULL,
  bytes        INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  approved_at  TEXT,
  approved_by  TEXT,
  PRIMARY KEY (capture_id, kind, n)
);
ALTER TABLE captures ADD COLUMN video_count INTEGER NOT NULL DEFAULT 0;
-- Photos already stored keep today's behaviour: a published note's photos count as approved.
INSERT OR IGNORE INTO capture_media (capture_id, kind, n, key, content_type, approved_at, approved_by)
  SELECT c.id, 'photo', CAST(j.key AS INTEGER), j.value, 'image/jpeg', c.published_at, CASE WHEN c.published_at IS NULL THEN NULL ELSE 'publish' END
    FROM captures c, json_each(c.media) j;
