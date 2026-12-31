import { describe, expect, it } from 'vitest';
import {
  ATTEMPT_LIMIT,
  ATTEMPT_WINDOW_SECONDS,
  type AttemptKind,
  type AuthStore,
  join,
  lockMentor,
  newPin,
  ownPinProblem,
  personPinHash,
  PIN_DIGITS,
  sameSecret,
  sha256,
  signIn,
  signOut,
  startingPinHash,
  type SessionRow,
  unlockMentor,
  whoIs,
} from '../src/worker/auth';

/** Same behavior as the D1 store, in memory. */
function memoryStore() {
  const sessions = new Map<string, SessionRow & { label: string | null; lastSeen?: string; accessPerson?: number | null }>();
  /** Roster people with a personal PIN: as the D1 store reads them. */
  const people = new Map<number, { name: string; active: boolean; pinHash: string | null; areas: string[]; role?: 'student' | 'mentor' }>();
  const settings = { starting: null as string | null };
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
      if (!s) return null;
      const p = s.accessPerson != null ? people.get(s.accessPerson) : undefined;
      return {
        expiresAt: s.expiresAt,
        mentorUntil: s.mentorUntil,
        accessUntil: s.accessUntil ?? null,
        accessAreas: p && p.active && p.pinHash ? JSON.stringify(p.areas) : null,
        accessName: p?.name ?? null,
        accessPerson: s.accessPerson ?? null,
      };
    },
    async touchSession(h, now) {
      const s = sessions.get(h);
      if (s) s.lastSeen = now;
    },
    async setTeam(h, teamId) {
      const s = sessions.get(h);
      if (s) Object.assign(s, { teamId, accessPerson: null, accessUntil: null });
    },
    async setMentorUntil(h, until) {
      const s = sessions.get(h);
      if (s) s.mentorUntil = until;
    },
    async signInPerson(id) {
      const p = people.get(id);
      return p && p.active && (p.role ?? 'student') === 'student' ? { id, pinHash: p.pinHash } : null;
    },
    async startingPinHash() {
      return settings.starting;
    },
    async setOwnPin(id, pinHash) {
      const p = people.get(id);
      if (!p || p.pinHash) return false;
      p.pinHash = pinHash;
      return true;
    },
    async setAccess(h, personId, until) {
      const s = sessions.get(h);
      if (s) Object.assign(s, { accessPerson: personId, accessUntil: until });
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
  return { store, sessions, people, settings };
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
    expect(await whoIs(store, token, later(1000))).toEqual({ team: 'home', admin: false, role: 'member', mentorUntil: null, areas: [], accessUntil: null, accessName: null, person: null });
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

describe('personal PINs', () => {
  /** Sam (id 7) has PIN 502718, opening the website area. */
  async function withSam(areas = ['website']) {
    const j = await joined();
    j.people.set(7, { name: 'Sam', active: true, pinHash: await personPinHash(7, '502718'), areas });
    return j;
  }
  const typeIt = (store: AuthStore, token: string, typed: string, now = T0, personId: number = 7) =>
    signIn(store, { token, personId, typed, ip: '1.1.1.1', now });

  it('opens only the areas a mentor gave that person, for 12 hours', async () => {
    const { store, token } = await withSam();
    expect(await typeIt(store, token, ' 502718 ')).toMatchObject({ ok: true, needNewPin: false, accessUntil: '2026-12-14T06:00:00.000Z' });
    expect(await whoIs(store, token, later(1000))).toMatchObject({ role: 'member', areas: ['website'], accessName: 'Sam' });
    expect((await whoIs(store, token, later(12 * 3_600_000)))?.areas).toEqual([]);
  });
  it("needs the right person: someone else's name with Sam's PIN is wrong", async () => {
    const { store, token, people } = await withSam();
    people.set(8, { name: 'Ana', active: true, pinHash: await personPinHash(8, '777000'), areas: [] });
    expect(await typeIt(store, token, '502718', T0, 8)).toMatchObject({ ok: false, status: 401 });
    expect(await typeIt(store, token, '502718', T0, 99)).toMatchObject({ ok: false, status: 401 });
  });
  it('a PIN alone is only the mentor PIN, never a student', async () => {
    const { store, token } = await withSam();
    expect(await unlockMentor(store, { token, typed: '502718', mentorPin: PIN, ip: '1.1.1.1', now: T0 })).toMatchObject({ ok: false, status: 401 });
  });
  it('the mentor PIN still opens everything, and replaces a personal sign-in', async () => {
    const { store, token } = await withSam();
    await typeIt(store, token, '502718');
    await unlockMentor(store, { token, typed: PIN, mentorPin: PIN, ip: '1.1.1.1', now: T0 });
    expect(await whoIs(store, token, T0)).toMatchObject({ role: 'mentor', areas: ['website', 'canva'], accessName: null, person: null });
  });
  it('a mentor taking the area away, hiding the person or resetting the PIN takes effect right away', async () => {
    const { store, token, people } = await withSam();
    await typeIt(store, token, '502718');
    people.get(7)!.areas = [];
    expect((await whoIs(store, token, T0))?.areas).toEqual([]);
    people.get(7)!.areas = ['canva'];
    expect((await whoIs(store, token, T0))?.areas).toEqual(['canva']);
    people.get(7)!.active = false;
    expect((await whoIs(store, token, T0))?.areas).toEqual([]);
    people.get(7)!.active = true;
    people.get(7)!.pinHash = null;
    expect((await whoIs(store, token, T0))?.person).toBeNull();
  });
  it("a hidden person or a mentor can't sign in this way, and it counts as wrong", async () => {
    const { store, token, people } = await withSam([]);
    people.get(7)!.active = false;
    expect(await typeIt(store, token, '502718')).toMatchObject({ ok: false, status: 401 });
    people.get(7)!.active = true;
    people.get(7)!.role = 'mentor';
    expect(await typeIt(store, token, '502718')).toMatchObject({ ok: false, status: 401 });
  });
  it('wrong PINs lock the IP out like the mentor PIN does', async () => {
    const { store, token } = await withSam();
    for (let i = 0; i < ATTEMPT_LIMIT; i++) await typeIt(store, token, '000000');
    expect(await typeIt(store, token, '502718')).toMatchObject({ status: 429 });
  });
  it('salts each hash with the person, so the same PIN never matches another person', async () => {
    expect(await personPinHash(7, '502718')).not.toBe(await personPinHash(8, '502718'));
  });
  it('lock ends a personal sign-in too', async () => {
    const { store, token } = await withSam();
    await typeIt(store, token, '502718');
    await lockMentor(store, token);
    expect((await whoIs(store, token, T0))?.areas).toEqual([]);
  });
  it('draws PINs of the right length from all digits', () => {
    const pins = Array.from({ length: 200 }, newPin);
    expect(pins.every((p) => new RegExp(`^\\d{${PIN_DIGITS}}$`).test(p))).toBe(true);
    expect(new Set(pins).size).toBeGreaterThan(190);
  });
});

describe('the starting PIN', () => {
  /** Kai (id 9) has not chosen a PIN yet. */
  async function withKai(starting: string | null = '864209') {
    const j = await joined();
    j.people.set(9, { name: 'Kai', active: true, pinHash: null, areas: [] });
    j.settings.starting = starting ? await startingPinHash(starting) : null;
    return j;
  }
  const first = (store: AuthStore, token: string, typed: string, newPin?: string) => signIn(store, { token, personId: 9, typed, newPin, ip: '1.1.1.1', now: T0 });

  it('waits for a mentor to set it', async () => {
    const { store, token } = await withKai(null);
    expect(await first(store, token, '864209')).toMatchObject({ ok: false, status: 503 });
  });
  it('asks for a PIN of their own and signs no one in until they choose one', async () => {
    const { store, token, people } = await withKai();
    expect(await first(store, token, '864209')).toEqual({ ok: true, needNewPin: true });
    expect((await whoIs(store, token, T0))?.person).toBeNull();
    expect(await first(store, token, '864209', '502718')).toMatchObject({ ok: true, needNewPin: false });
    expect(await whoIs(store, token, T0)).toMatchObject({ person: { id: 9, name: 'Kai' } });
    expect(people.get(9)!.pinHash).toBe(await personPinHash(9, '502718'));
  });
  it('stops working for them once they chose; their own PIN works', async () => {
    const { store, token } = await withKai();
    await first(store, token, '864209', '502718');
    expect(await first(store, token, '864209')).toMatchObject({ ok: false, status: 401 });
    expect(await first(store, token, '502718')).toMatchObject({ ok: true, needNewPin: false });
  });
  it('a wrong starting PIN counts as wrong', async () => {
    const { store, token } = await withKai();
    expect(await first(store, token, '111222')).toMatchObject({ ok: false, status: 401 });
    expect(await first(store, token, '111222', '502718')).toMatchObject({ ok: false, status: 401 });
  });
  it('refuses own PINs that are the wrong length, the starting PIN, or easy to guess', async () => {
    const { store, token } = await withKai();
    for (const bad of ['1234', '12345a', '864209', '000000', '123456', '654321', '890123']) {
      expect(await first(store, token, '864209', bad)).toMatchObject({ ok: false, status: 400 });
    }
    expect((await whoIs(store, token, T0))?.person).toBeNull();
  });
  it('if someone set it first, says so instead of replacing it', async () => {
    const { store, token, people } = await withKai();
    const sneak = { ...people.get(9)! };
    await first(store, token, '864209', '502718');
    people.set(9, { ...sneak, pinHash: null });
    // A second phone types the starting PIN while the first save is in flight: setOwnPin refuses it.
    const realSet = store.setOwnPin;
    store.setOwnPin = async () => false;
    expect(await first(store, token, '864209', '777000')).toMatchObject({ ok: false, status: 409 });
    store.setOwnPin = realSet;
  });
  it('ownPinProblem: plain digits that are not a run are fine', () => {
    expect(ownPinProblem('502718', null, null)).toBeNull();
    expect(ownPinProblem('112233', null, null)).toBeNull();
  });
});

describe('signOut', () => {
  it('removes the session', async () => {
    const { store, token } = await joined();
    await signOut(store, token);
    expect(await whoIs(store, token, T0)).toBeNull();
  });
});
