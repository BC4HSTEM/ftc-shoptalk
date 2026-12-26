-- Each student's GitHub username, set by a mentor on the roster page. The quest page compares it with the account
-- that pushed to or opened a pull request from that student's task branch, so a mentor can see who really did the work.
-- GitHub usernames are already public; this keeps them in the team database only, never in git.
ALTER TABLE roster ADD COLUMN github_login TEXT;
CREATE UNIQUE INDEX roster_github_login ON roster (github_login COLLATE NOCASE) WHERE github_login IS NOT NULL;
