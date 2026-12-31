/**
 * Sign-in rules (milestone 3), kept free of Hono and D1 so they can be tested directly.
 *
 * - A phone joins the team by typing the join code. It gets a random session cookie for 120 days.
 * - A mentor types the mentor PIN on a joined phone to unlock admin pages for 12 hours.
 * - A student taps their name and types their own PIN to say who is at the keyboard, also for 12 hours. ShopTalk Quest
 *   uses it to know whose quests these are on a shared computer. The PIN also opens the mentor areas a mentor ticked for
 *   them, if any (src/shared/access.ts).
 * - The first time, a student types the team's starting PIN (a mentor sets it on the roster page) and must then choose
 *   their own. A mentor can reset someone back to the starting PIN. Because the name comes first, two students may
 *   choose the same PIN without either finding out.
 * - Wrong codes and PINs are counted per IP address; too many in 10 minutes locks that IP out for the
 *   rest of the window.
 */

import { AREAS, cleanAreas, type Area } from '../shared/access';

export const SESSION_COOKIE = 'st_session';
export const SESSION_DAYS = 120;
export const MENTOR_HOURS = 12;
export const ATTEMPT_LIMIT = 10;
/** Personal PINs are this many digits. */
export const PIN_DIGITS = 6;
export const ATTEMPT_WINDOW_SECONDS = 10 * 60;

/** Wrong tries are counted per kind: the join code, PINs typed on a joined phone, the alumni code, alumni PINs. */
export type AttemptKind = 'join' | 'pin' | 'alumni-code' | 'alumni-pin';

export interface SessionRow {
  /** The team this device joined. */
  teamId?: string;
  expiresAt: string;
  mentorUntil: string | null;
  /** Unlocked with a personal PIN until (null: not). */
  accessUntil?: string | null;
  /** That person's areas as stored on the roster (JSON), or null once their PIN is removed or they are hidden. */
  accessAreas?: string | null;
  accessName?: string | null;
  /** Whose personal PIN unlocked this phone (null: none). */
  accessPerson?: number | null;
  /** That person's roster role: a team mentor signed in gets mentor mode for their team. */
  accessRole?: string | null;
}

/** A student about to sign in: their own PIN's hash, or null while they still use the starting PIN. */
export interface SignInPerson {
  id: number;
  pinHash: string | null;
  role?: 'student' | 'mentor';
}

/** Storage the rules need. D1 in production (see store.ts), a Map in tests. */
export interface AuthStore {
  createSession(tokenHash: string, expiresAt: string, label: string | null, teamId: string): Promise<void>;
  /** Moves a device to another team; also ends any personal-PIN sign-in, which belonged to the old team. */
  setTeam(tokenHash: string, teamId: string): Promise<void>;
  getSession(tokenHash: string): Promise<SessionRow | null>;
  touchSession(tokenHash: string, now: string): Promise<void>;
  setMentorUntil(tokenHash: string, until: string | null): Promise<void>;
  /** An active person on that team's roster, or null (hidden, another team's, or no such id). */
  signInPerson(id: number, teamId: string): Promise<SignInPerson | null>;
  /** The hash of that team's starting PIN (startingPinHash), or null until a mentor sets one. */
  startingPinHash(teamId: string): Promise<string | null>;
  /** Saves a student's own PIN if they still have none; false if someone set it first. */
  setOwnPin(id: number, pinHash: string): Promise<boolean>;
  /** A phone unlocked with someone's personal PIN, until when (null, null: locked). */
  setAccess(tokenHash: string, personId: number | null, until: string | null): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  /** Records one failed attempt and returns how many there have been in the current window. */
  recordFailure(ip: string, kind: AttemptKind, nowSeconds: number, windowSeconds: number): Promise<number>;
  /** Failures in the current window, without recording one. */
  failures(ip: string, kind: AttemptKind, nowSeconds: number, windowSeconds: number): Promise<number>;
  clearFailures(ip: string, kind: AttemptKind): Promise<void>;
}

export interface Who {
  /** The team this device joined (src/shared/teams.ts). */
  team: string;
  /**
   * A program admin: unlocked with the mentor PIN. Admins add and edit teams and switch between them. A team mentor
   * (signed in with their own PIN) is a mentor on their team only.
   */
  admin?: boolean;
  /** Every joined phone is a member; mentor while the PIN unlock lasts. */
  role: 'member' | 'mentor';
  mentorUntil: string | null;
  /** Mentor areas this phone may use: all of them for a mentor, the ticked ones after a personal PIN. */
  areas: Area[];
  /** While a personal PIN is unlocked: until when, and whose PIN it is. */
  accessUntil: string | null;
  accessName: string | null;
  /** Who is at the keyboard: the person whose personal PIN is on (null for the mentor PIN or no PIN). */
  person: { id: number; name: string } | null;
}

export type Result<T> = ({ ok: true } & T) | { ok: false; status: 400 | 401 | 409 | 429 | 503; error: string };

const bytesToHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function sha256(text: string): Promise<string> {
  return bytesToHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** 256 random bits, URL-safe. */
export function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A random personal PIN of PIN_DIGITS digits, every value equally likely. */
export function newPin(): string {
  const max = 10 ** PIN_DIGITS;
  const limit = Math.floor(0x1_0000_0000 / max) * max;   // reject the top few values so no PIN is likelier
  for (;;) {
    const [n] = crypto.getRandomValues(new Uint32Array(1));
    if (n < limit) return String(n % max).padStart(PIN_DIGITS, '0');
  }
}

/** What is stored for a personal PIN: salted with the person's id, so two people's hashes never match. */
export const personPinHash = (personId: number, pin: string) => sha256(`${personId}:${normalizeCode(pin)}`);
/** What is stored for the team's starting PIN. */
export const startingPinHash = (pin: string) => sha256(`starting:${normalizeCode(pin)}`);

/**
 * Why a PIN can't be someone's own (null: it can). Digits only, PIN_DIGITS long, not the starting PIN, and not one
 * that is quick to guess: all the same digit, or counting up or down (123456, 987654).
 */
export function ownPinProblem(pin: string, startingHash: string | null, typedHash: string | null): string | null {
  if (!new RegExp(`^\\d{${PIN_DIGITS}}$`).test(pin)) return `Your PIN must be ${PIN_DIGITS} digits.`;
  if (startingHash && typedHash === startingHash) return 'Choose a PIN of your own, not the starting PIN.';
  const d = [...pin].map(Number);
  const steps = new Set(d.slice(1).map((x, i) => (x - d[i] + 10) % 10));
  if (steps.size === 1 && [0, 1, 9].includes([...steps][0])) return 'That PIN is too easy to guess. Mix the digits up.';
  return null;
}

/**
 * How a code is compared, so phone keyboards can't break it: case is ignored, runs of spaces count as
 * one, and "smart" punctuation (– — ’ “) counts as the plain character (- ' ").
 */
export function normalizeCode(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Compares a typed secret with the real one without leaking, through timing, how much matched.
 * Hashing first makes both sides the same length.
 */
export async function sameSecret(typed: string, actual: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(normalizeCode(typed)), sha256(normalizeCode(actual))]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const addMs = (now: Date, ms: number) => new Date(now.getTime() + ms).toISOString();
const tooMany = (): Result<never> => ({
  ok: false,
  status: 429,
  error: `Too many wrong tries. Wait ${ATTEMPT_WINDOW_SECONDS / 60} minutes and try again.`,
});

async function checkSecret(
  store: AuthStore,
  kind: AttemptKind,
  typed: unknown,
  actual: string | undefined,
  ip: string,
  now: Date,
): Promise<Result<object>> {
  if (!actual) return { ok: false, status: 503, error: `The ${kind === 'join' ? 'join code' : 'mentor PIN'} has not been set up on the server yet.` };
  const nowS = Math.floor(now.getTime() / 1000);
  if ((await store.failures(ip, kind, nowS, ATTEMPT_WINDOW_SECONDS)) >= ATTEMPT_LIMIT) return tooMany();
  if (typeof typed !== 'string' || !typed.trim()) return { ok: false, status: 400, error: 'Type the code first.' };
  if (!(await sameSecret(typed, actual))) {
    const n = await store.recordFailure(ip, kind, nowS, ATTEMPT_WINDOW_SECONDS);
    return n >= ATTEMPT_LIMIT ? tooMany() : { ok: false, status: 401, error: kind === 'join' ? 'That join code is not right.' : 'That PIN is not right.' };
  }
  await store.clearFailures(ip, kind);
  return { ok: true };
}

/** Join code typed on a phone → a new session token (the cookie value). */
export async function join(
  store: AuthStore,
  opts: { typed: unknown; joinCode: string | undefined; ip: string; label: string | null; teamId?: string; now?: Date },
): Promise<Result<{ token: string; expiresAt: string }>> {
  const now = opts.now ?? new Date();
  const check = await checkSecret(store, 'join', opts.typed, opts.joinCode, opts.ip, now);
  if (!check.ok) return check;
  const token = newToken();
  const expiresAt = addMs(now, SESSION_DAYS * 86_400_000);
  await store.createSession(await sha256(token), expiresAt, opts.label, opts.teamId ?? 'home');
  return { ok: true, token, expiresAt };
}

/** Who a cookie belongs to, or null when it is missing, unknown or expired. */
export async function whoIs(store: AuthStore, token: string | undefined, now: Date = new Date()): Promise<Who | null> {
  if (!token) return null;
  const hash = await sha256(token);
  const s = await store.getSession(hash);
  if (!s) return null;
  if (s.expiresAt <= now.toISOString()) {
    await store.deleteSession(hash);
    return null;
  }
  await store.touchSession(hash, now.toISOString());
  const team = s.teamId || 'home';
  const mentor = s.mentorUntil !== null && s.mentorUntil > now.toISOString();
  if (mentor) return { team, admin: true, role: 'mentor', mentorUntil: s.mentorUntil, areas: [...AREAS], accessUntil: null, accessName: null, person: null };
  // accessAreas is null once the person is hidden or their PIN is removed: then the unlock is over.
  const signedIn = Boolean(s.accessUntil && s.accessUntil > now.toISOString() && s.accessAreas != null && s.accessPerson != null);
  return signedIn
    ? {
        team,
        admin: false,
        // A team mentor's own PIN opens every mentor page of their team, never the program admin ones.
        role: s.accessRole === 'mentor' ? 'mentor' : 'member',
        mentorUntil: null,
        areas: s.accessRole === 'mentor' ? [...AREAS] : cleanAreas(s.accessAreas),
        accessUntil: s.accessUntil!,
        accessName: s.accessName ?? null,
        person: { id: s.accessPerson!, name: s.accessName ?? '' },
      }
    : { team, admin: false, role: 'member', mentorUntil: null, areas: [], accessUntil: null, accessName: null, person: null };
}

/**
 * A PIN typed on a joined phone. The mentor PIN → mentor for MENTOR_HOURS. Someone's personal PIN → signed in as them,
 * with the areas a mentor gave them (maybe none), for MENTOR_HOURS. Wrong PINs of either kind count toward the same per-IP limit.
 */
export async function unlockMentor(
  store: AuthStore,
  opts: { token: string | undefined; typed: unknown; mentorPin: string | undefined; ip: string; now?: Date },
): Promise<Result<{ mentorUntil: string | null; accessUntil: string | null }>> {
  const now = opts.now ?? new Date();
  if (!(await whoIs(store, opts.token, now))) return { ok: false, status: 401, error: 'Join the team on this phone first.' };
  if (!opts.mentorPin) return { ok: false, status: 503, error: 'The mentor PIN has not been set up on the server yet.' };
  const nowS = Math.floor(now.getTime() / 1000);
  if ((await store.failures(opts.ip, 'pin', nowS, ATTEMPT_WINDOW_SECONDS)) >= ATTEMPT_LIMIT) return tooMany();
  if (typeof opts.typed !== 'string' || !opts.typed.trim()) return { ok: false, status: 400, error: 'Type the code first.' };

  const hash = await sha256(opts.token!);
  const until = addMs(now, MENTOR_HOURS * 3_600_000);
  if (opts.mentorPin && (await sameSecret(opts.typed, opts.mentorPin))) {
    await store.clearFailures(opts.ip, 'pin');
    await store.setAccess(hash, null, null);
    await store.setMentorUntil(hash, until);
    return { ok: true, mentorUntil: until, accessUntil: null };
  }
  const n = await store.recordFailure(opts.ip, 'pin', nowS, ATTEMPT_WINDOW_SECONDS);
  return n >= ATTEMPT_LIMIT ? tooMany() : { ok: false, status: 401, error: 'That PIN is not right.' };
}

/**
 * A student signing in: their name (roster id), then their PIN. With their own PIN → signed in as them for
 * MENTOR_HOURS. Still on the starting PIN → { needNewPin: true } and nothing else, until they send `newPin` with it:
 * then that becomes their own PIN and they are signed in. Wrong PINs count toward the same per-IP limit as the mentor PIN.
 */
export async function signIn(
  store: AuthStore,
  opts: { token: string | undefined; personId: unknown; typed: unknown; newPin?: unknown; ip: string; now?: Date },
): Promise<Result<{ needNewPin: true } | { needNewPin: false; accessUntil: string }>> {
  const now = opts.now ?? new Date();
  const who = await whoIs(store, opts.token, now);
  if (!who) return { ok: false, status: 401, error: 'Join the team on this phone first.' };
  const nowS = Math.floor(now.getTime() / 1000);
  if ((await store.failures(opts.ip, 'pin', nowS, ATTEMPT_WINDOW_SECONDS)) >= ATTEMPT_LIMIT) return tooMany();
  if (typeof opts.typed !== 'string' || !opts.typed.trim()) return { ok: false, status: 400, error: 'Type your PIN first.' };
  const wrong = async (): Promise<Result<never>> => {
    const n = await store.recordFailure(opts.ip, 'pin', nowS, ATTEMPT_WINDOW_SECONDS);
    return n >= ATTEMPT_LIMIT ? tooMany() : { ok: false, status: 401, error: 'That PIN is not right.' };
  };
  const person = typeof opts.personId === 'number' && Number.isInteger(opts.personId) ? await store.signInPerson(opts.personId, who.team) : null;
  if (!person) return wrong();

  const hash = await sha256(opts.token!);
  const signInAs = async (): Promise<Result<{ needNewPin: false; accessUntil: string }>> => {
    const until = addMs(now, MENTOR_HOURS * 3_600_000);
    await store.clearFailures(opts.ip, 'pin');
    await store.setMentorUntil(hash, null);
    await store.setAccess(hash, person.id, until);
    return { ok: true, needNewPin: false, accessUntil: until };
  };
  if (person.pinHash) return sameHash(await personPinHash(person.id, opts.typed), person.pinHash) ? signInAs() : wrong();
  // Students know the starting PIN, so a mentor never uses it: a program admin or team mentor gives them their own.
  if (person.role === 'mentor') return { ok: false, status: 401, error: 'Mentors sign in with their own PIN. Ask a program admin to give you one on the Team roster page.' };

  const starting = await store.startingPinHash(who.team);
  if (!starting) return { ok: false, status: 503, error: "A mentor hasn't set the team's starting PIN yet. Ask one to set it on the Team roster page." };
  if (!sameHash(await startingPinHash(opts.typed), starting)) return wrong();
  if (opts.newPin === undefined || opts.newPin === null || opts.newPin === '') return { ok: true, needNewPin: true };
  if (typeof opts.newPin !== 'string') return { ok: false, status: 400, error: `Your PIN must be ${PIN_DIGITS} digits.` };
  const chosen = opts.newPin.trim();
  const problem = ownPinProblem(chosen, starting, /^\d+$/.test(chosen) ? await startingPinHash(chosen) : null);
  if (problem) return { ok: false, status: 400, error: problem };
  if (!(await store.setOwnPin(person.id, await personPinHash(person.id, chosen)))) {
    return { ok: false, status: 409, error: 'Someone already set a PIN for this name. Type that PIN, or ask a mentor to reset it.' };
  }
  return signInAs();
}

/** Compares two hex hashes in constant time. */
function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Ends mentor mode and any personal-PIN unlock on this phone. */
export async function lockMentor(store: AuthStore, token: string | undefined): Promise<void> {
  if (!token) return;
  const hash = await sha256(token);
  await store.setMentorUntil(hash, null);
  await store.setAccess(hash, null, null);
}

export async function signOut(store: AuthStore, token: string | undefined): Promise<void> {
  if (token) await store.deleteSession(await sha256(token));
}
