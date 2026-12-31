/** D1 (Cloudflare's SQLite) storage for the sign-in rules in auth.ts and for the roster. */
import type { AttemptKind, AuthStore, SessionRow } from './auth';

export function d1AuthStore(db: D1Database): AuthStore {
  return {
    async createSession(tokenHash, expiresAt, label, teamId) {
      await db.prepare('INSERT INTO sessions (token_hash, expires_at, label, team_id) VALUES (?, ?, ?, ?)').bind(tokenHash, expiresAt, label, teamId).run();
    },
    async setTeam(tokenHash, teamId) {
      await db.prepare('UPDATE sessions SET team_id = ?, access_person = NULL, access_until = NULL WHERE token_hash = ?').bind(teamId, tokenHash).run();
    },
    async getSession(tokenHash) {
      return db
        // A personal-PIN unlock carries the person's current areas: none once their PIN is removed or they are hidden.
        .prepare(
          `SELECT s.team_id AS teamId, s.expires_at AS expiresAt, s.mentor_until AS mentorUntil, s.access_until AS accessUntil,
                  CASE WHEN r.active = 1 AND r.pin_hash IS NOT NULL THEN r.areas END AS accessAreas, r.name AS accessName, s.access_person AS accessPerson, r.role AS accessRole
           FROM sessions s LEFT JOIN roster r ON r.id = s.access_person
           WHERE s.token_hash = ?`,
        )
        .bind(tokenHash)
        .first<SessionRow>();
    },
    async touchSession(tokenHash, now) {
      await db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').bind(now, tokenHash).run();
    },
    async setMentorUntil(tokenHash, until) {
      await db.prepare('UPDATE sessions SET mentor_until = ? WHERE token_hash = ?').bind(until, tokenHash).run();
    },
    async signInPerson(id, teamId) {
      return db
        .prepare('SELECT id, pin_hash AS pinHash, role FROM roster WHERE id = ? AND team_id = ? AND active = 1')
        .bind(id, teamId)
        .first<{ id: number; pinHash: string | null; role: 'student' | 'mentor' }>();
    },
    async startingPinHash(teamId) {
      const row = await db.prepare("SELECT value FROM team_values WHERE team_id = ? AND key = 'starting_pin_hash'").bind(teamId).first<{ value: string }>();
      return row?.value ?? null;
    },
    async setOwnPin(id, pinHash) {
      const r = await db.prepare('UPDATE roster SET pin_hash = ? WHERE id = ? AND pin_hash IS NULL').bind(pinHash, id).run();
      return r.meta.changes > 0;
    },
    async setAccess(tokenHash, personId, until) {
      await db.prepare('UPDATE sessions SET access_person = ?, access_until = ? WHERE token_hash = ?').bind(personId, until, tokenHash).run();
    },
    async deleteSession(tokenHash) {
      await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    },
    async recordFailure(ip: string, kind: AttemptKind, now: number, win: number) {
      // Start a new window when the old one has ended, otherwise count up.
      const row = await db
        .prepare(
          `INSERT INTO login_attempts (ip, kind, window_start, count) VALUES (?1, ?2, ?3, 1)
           ON CONFLICT (ip, kind) DO UPDATE SET
             count        = CASE WHEN ?3 - window_start >= ?4 THEN 1  ELSE count + 1 END,
             window_start = CASE WHEN ?3 - window_start >= ?4 THEN ?3 ELSE window_start END
           RETURNING count`,
        )
        .bind(ip, kind, now, win)
        .first<{ count: number }>();
      return row?.count ?? 1;
    },
    async failures(ip, kind, now, win) {
      const row = await db
        .prepare('SELECT count FROM login_attempts WHERE ip = ? AND kind = ? AND ? - window_start < ?')
        .bind(ip, kind, now, win)
        .first<{ count: number }>();
      return row?.count ?? 0;
    },
    async clearFailures(ip, kind) {
      await db.prepare('DELETE FROM login_attempts WHERE ip = ? AND kind = ?').bind(ip, kind).run();
    },
  };
}
