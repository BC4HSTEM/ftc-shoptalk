-- A student checked (and maybe edited) the PARTY entry: it is theirs now, and the AI never redrafts it.
ALTER TABLE captures ADD COLUMN party_checked_by TEXT;
ALTER TABLE captures ADD COLUMN party_checked_at TEXT;
