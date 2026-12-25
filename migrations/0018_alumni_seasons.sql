-- Alumni profile additions (docs/alumni.md): years in FIRST LEGO League, and which FTC seasons they were on the team.
ALTER TABLE alumni ADD COLUMN fll_years TEXT;              -- e.g. "2014-2017", free text
ALTER TABLE alumni ADD COLUMN seasons TEXT NOT NULL DEFAULT '[]';  -- JSON list of season ids, e.g. ["2019-2020","2020-2021"]
