-- AI drafts of a design-process (PARTY) entry for each capture, made from its words (summarizer plug-in).
-- party: JSON {stepId: text}. party_flags: JSON list of numbers in the draft that the builder never said.
ALTER TABLE captures ADD COLUMN party TEXT;
ALTER TABLE captures ADD COLUMN party_flags TEXT;
ALTER TABLE captures ADD COLUMN party_model TEXT;
ALTER TABLE captures ADD COLUMN party_at TEXT;
ALTER TABLE captures ADD COLUMN party_error TEXT;
