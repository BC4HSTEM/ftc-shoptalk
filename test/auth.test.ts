import { describe, expect, it } from 'vitest';
import {
  ATTEMPT_LIMIT,
  ATTEMPT_WINDOW_SECONDS,
  type AttemptKind,
  type AuthStore,
  join,
  lockMentor,
  sameSecret,
  sha256,
  signOut,
  type SessionRow,
  unlockMentor,
  whoIs,
} from '../src/worker/auth';

/** Same behavior as the D1 store, in memory. */
function memoryStore() {
  const sessions = new Map<string, SessionRow & { label: string | null; lastSeen?: string }>();
  const attempts = new Map<string, { windowStart: number; count: number }>();
  const live = (ip: string, kind: AttemptKind, now: number, win: number) => {
    const a = attempts.get(`${ip}|${kind}`);
    return a && now - a.windowStart < win ? a : undefined;
  };
  const store: AuthStore = {
    async createSession(h, expiresAt, label) {
      sessions.set(h, { expiresAt, mentorUntil: null, label });
    },
    async getSession(h) {
      const s = sessions.get(h);
      return s ? { expiresAt: s.expiresAt, mentorUntil: s.mentorUntil } : null;
    },
    async touchSession(h, now) {
      const s = sessions.get(h);
      if (s) s.lastSeen = now;
    },
    async setMentorUntil(h, until) {
      const s = sessions.get(h);
      if (s) s.mentorUntil = until;
    },
    async deleteSession(h) {
      sessions.delete(h);
    },
    async recordFailure(ip, kind, now, win) {
      const a = live(ip, kind, now, win) ?? { windowStart: now, count: 0 };
      a.count += 1;
      attempts.set(`${ip}|${kind}`, a);
      return a.count;
    },
    async failures(ip, kind, now, win) {
      return live(ip, kind, now, win)?.count ?? 0;
    },
    async clearFailures(ip, kind) {
      attempts.delete(`${ip}|${kind}`);
    },
  };
  return { store, sessions };
}

const JOIN = 'Carrot-Hive-42';
const PIN = '7319';
const T0 = new Date('2026-12-13T18:00:00Z');
const later = (ms: number) => new Date(T0.getTime() + ms);

async function joined() {
  const m = memoryStore();
  const r = await join(m.store, { typed: JOIN, joinCode: JOIN, ip: '1.1.1.1', label: 'test phone', now: T0 });
  if (!r.ok) throw new Error(r.error);
  return { ...m, token: r.token };
}

describe('sameSecret', () => {
  it('ignores case and surrounding spaces', async () => {
    expect(await sameSecret('  carrot-hive-42 ', JOIN)).toBe(true);
  });
  it('accepts what phone keyboards do to dashes, apostrophes and spaces', async () => {
    expect(await sameSecret('Carrot\u2013Hive\u201442', JOIN)).toBe(true); // en and em dash
    expect(await sameSecret('team\u2019s  code', "team's code")).toBe(true); // curly apostrophe, double space
  });
  it('rejects a different code', async () => {
    expect(await sameSecret('carrot-hive-43', JOIN)).toBe(false);
  });
});

describe('join', () => {
  it('gives a phone a session for 120 days, storing only a hash of the token', async () => {
    const { sessions, token } = await joined();
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(sessions.has(token)).toBe(false);
    expect(sessions.get(await sha256(token))?.expiresAt).toBe('2027-04-12T18:00:00.000Z');
  });
  it('refuses a wrong code', async () => {
    const { store } = memoryStore();
    const r = await join(store, { typed: 'nope', joinCode: JOIN, ip: '1.1.1.1', label: null, now: T0 });
    expect(r).toMatchObject({ ok: false, status: 401 });
  });
  it('refuses an empty code without counting it', async () => {
    const { store } = memoryStore();
    expect(await join(store, { typed: '  ', joinCode: JOIN, ip: '1.1.1.1', label: null, now: T0 })).toMatchObject({ status: 400 });
    expect(await store.failures('1.1.1.1', 'join', T0.getTime() / 1000, ATTEMPT_WINDOW_SECONDS)).toBe(0);
  });
  it('says so when the server has no join code set', async () => {
    const { store } = memoryStore();
    expect(await join(store, { typed: JOIN, joinCode: undefined, ip: '1.1.1.1', label: null, now: T0 })).toMatchObject({ status: 503 });
  });
  it(`locks an IP out after ${ATTEMPT_LIMIT} wrong codes, even for the right code, until the window ends`, async () => {
    const { store } = memoryStore();
    for (let i = 0; i < ATTEMPT_LIMIT - 1; i++) {
      expect(await join(store, { typed: `x${i}`, joinCode: JOIN, ip: '2.2.2.2', label: null, now: T0 })).toMatchObject({ status: 401 });
    }
    expect(await join(store, { typed: 'last', joinCode: JOIN, ip: '2.2.2.2', label: null, now: T0 })).toMatchObject({ status: 429 });
    expect(await join(store, { typed: JOIN, joinCode: JOIN, ip: '2.2.2.2', label: null, now: T0 })).toMatchObject({ status: 429 });
    // Another IP is not affected.
    expect(await join(store, { typed: JOIN, joinCode: JOIN, ip: '3.3.3.3', label: null, now: T0 })).toMatchObject({ ok: true });
    // After the window, the locked IP can try again.
    const after = later(ATTEMPT_WINDOW_SECONDS * 1000);
    expect(await join(store, { typed: JOIN, joinCode: JOIN, ip: '2.2.2.2', label: null, now: after })).toMatchObject({ ok: true });
  });
  it('a right code clears earlier wrong tries', async () => {
    const { store } = memoryStore();
    await join(store, { typed: 'bad', joinCode: JOIN, ip: '4.4.4.4', label: null, now: T0 });
    await join(store, { typed: JOIN, joinCode: JOIN, ip: '4.4.4.4', label: null, now: T0 });
    expect(await store.failures('4.4.4.4', 'join', T0.getTime() / 1000, ATTEMPT_WINDOW_SECONDS)).toBe(0);
  });
});

describe('whoIs', () => {
  it('knows a joined phone as a member', async () => {
    const { store, token } = await joined();
    expect(await whoIs(store, token, later(1000))).toEqual({ role: 'member', mentorUntil: null });
  });
  it('does not know a missing or made-up cookie', async () => {
    const { store } = await joined();
    expect(await whoIs(store, undefined, T0)).toBeNull();
    expect(await whoIs(store, 'made-up', T0)).toBeNull();
  });
  it('forgets an expired session', async () => {
    const { store, sessions, token } = await joined();
    expect(await whoIs(store, token, later(121 * 86_400_000))).toBeNull();
    expect(sessions.size).toBe(0);
  });
});

describe('mentor PIN', () => {
  it('unlocks mentor for 12 hours, then goes back to member', async () => {
    const { store, token } = await joined();
    const r = await unlockMentor(store, { token, typed: PIN, mentorPin: PIN, ip: '1.1.1.1', now: T0 });
    expect(r).toMatchObject({ ok: true, mentorUntil: '2026-12-14T06:00:00.000Z' });
    expect((await whoIs(store, token, later(11 * 3_600_000)))?.role).toBe('mentor');
    expect((await whoIs(store, token, later(12 * 3_600_000)))?.role).toBe('member');
  });
  it('needs a joined phone', async () => {
    const { store } = memoryStore();
    expect(await unlockMentor(store, { token: 'nope', typed: PIN, mentorPin: PIN, ip: '1.1.1.1', now: T0 })).toMatchObject({ status: 401 });
  });
  it('refuses a wrong PIN and rate-limits PIN guesses separately from join codes', async () => {
    const { store, token } = await joined();
    for (let i = 0; i < ATTEMPT_LIMIT; i++) await unlockMentor(store, { token, typed: '0000', mentorPin: PIN, ip: '1.1.1.1', now: T0 });
    expect(await unlockMentor(store, { token, typed: PIN, mentorPin: PIN, ip: '1.1.1.1', now: T0 })).toMatchObject({ status: 429 });
    expect(await join(store, { typed: JOIN, joinCode: JOIN, ip: '1.1.1.1', label: null, now: T0 })).toMatchObject({ ok: true });
  });
  it('lock ends mentor mode right away', async () => {
    const { store, token } = await joined();
    await unlockMentor(store, { token, typed: PIN, mentorPin: PIN, ip: '1.1.1.1', now: T0 });
    await lockMentor(store, token);
    expect((await whoIs(store, token, T0))?.role).toBe('member');
  });
});

describe('signOut', () => {
  it('removes the session', async () => {
    const { store, token } = await joined();
    await signOut(store, token);
    expect(await whoIs(store, token, T0)).toBeNull();
  });
});
