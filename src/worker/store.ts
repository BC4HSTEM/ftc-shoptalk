/** D1 (Cloudflare's SQLite) storage for the sign-in rules in auth.ts and for the roster. */
import type { AttemptKind, AuthStore, SessionRow } from './auth';

export function d1AuthStore(db: D1Database): AuthStore {
  return {
    async createSession(tokenHash, expiresAt, label) {
      await db.prepare('INSERT INTO sessions (token_hash, expires_at, label) VALUES (?, ?, ?)').bind(tokenHash, expiresAt, label).run();
    },
    async getSession(tokenHash) {
      return db
        .prepare('SELECT expires_at AS expiresAt, mentor_until AS mentorUntil FROM sessions WHERE token_hash = ?')
        .bind(tokenHash)
        .first<SessionRow>();
    },
    async touchSession(tokenHash, now) {
      await db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').bind(now, tokenHash).run();
    },
    async setMentorUntil(tokenHash, until) {
      await db.prepare('UPDATE sessions SET mentor_until = ? WHERE token_hash = ?').bind(until, tokenHash).run();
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
