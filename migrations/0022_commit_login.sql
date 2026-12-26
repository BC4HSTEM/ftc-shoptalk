-- Team points (docs/points.md): the GitHub account that made each commit, when GitHub knows it, so a commit counts
-- for the student whose GitHub username is on the roster. Older commits fall back to matching the git author name.
ALTER TABLE commits ADD COLUMN login TEXT;
