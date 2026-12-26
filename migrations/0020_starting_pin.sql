-- The team's starting PIN: every student signs in with it the first time, then must choose their own PIN.
-- A mentor sets it on the roster page. Only a hash is kept: SHA-256 of "starting:<PIN>".
-- Sign-in is now "tap your name, then your PIN", so two students may choose the same PIN without either learning so.
CREATE TABLE team_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
