-- Personal PINs: a mentor gives a team member their own PIN that opens only some mentor areas (src/shared/access.ts).

-- Only a hash of the PIN is kept: SHA-256 of "<roster id>:<PIN>", so the same PIN never hashes the same for two people.
ALTER TABLE roster ADD COLUMN pin_hash TEXT;
-- JSON list of areas the PIN opens, e.g. ["website","canva"].
ALTER TABLE roster ADD COLUMN areas TEXT NOT NULL DEFAULT '[]';

-- A phone unlocked with a personal PIN: whose PIN, and until when. The areas are read from the roster on every
-- request, so a mentor taking an area away, hiding the person or removing their PIN takes effect right away.
ALTER TABLE sessions ADD COLUMN access_person INTEGER REFERENCES roster (id);
ALTER TABLE sessions ADD COLUMN access_until TEXT;
