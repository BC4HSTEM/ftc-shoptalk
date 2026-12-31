-- Parent consent for AI drafts, ticked per student on the roster (docs/teams.md). AI drafts are made only for notes by
-- someone ticked. The home team's parents and mentors agreed before this column existed, so its people start ticked.
ALTER TABLE roster ADD COLUMN ai_consent INTEGER NOT NULL DEFAULT 0;
UPDATE roster SET ai_consent = 1 WHERE team_id = 'home';
