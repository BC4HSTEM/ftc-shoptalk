/**
 * Sign-in rules (milestone 3), kept free of Hono and D1 so they can be tested directly.
 *
 * - A phone joins the team by typing the join code. It gets a random session cookie for 120 days.
 * - A mentor types the mentor PIN on a joined phone to unlock admin pages for 12 hours.
 * - Wrong codes and PINs are counted per IP address; too many in 10 minutes locks that IP out for the
 *   rest of the window.
 */

export const SESSION_COOKIE = 'st_session';
export const SESSION_DAYS = 120;
export const MENTOR_HOURS = 12;
export const ATTEMPT_LIMIT = 10;
export const ATTEMPT_WINDOW_SECONDS = 10 * 60;

export type AttemptKind = 'join' | 'pin';

export interface SessionRow {
  expiresAt: string;
  mentorUntil: string | null;
}

/** Storage the rules need. D1 in production (see store.ts), a Map in tests. */
export interface AuthStore {
  createSession(tokenHash: string, expiresAt: string, label: string | null): Promise<void>;
  getSession(tokenHash: string): Promise<SessionRow | null>;
  touchSession(tokenHash: string, now: string): Promise<void>;
  setMentorUntil(tokenHash: string, until: string | null): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  /** Records one failed attempt and returns how many there have been in the current window. */
  recordFailure(ip: string, kind: AttemptKind, nowSeconds: number, windowSeconds: number): Promise<number>;
  /** Failures in the current window, without recording one. */
  failures(ip: string, kind: AttemptKind, nowSeconds: number, windowSeconds: number): Promise<number>;
  clearFailures(ip: string, kind: AttemptKind): Promise<void>;
}

export interface Who {
  /** Every joined phone is a member; mentor while the PIN unlock lasts. */
  role: 'member' | 'mentor';
  mentorUntil: string | null;
}

export type Result<T> = ({ ok: true } & T) | { ok: false; status: 400 | 401 | 429 | 503; error: string };

const bytesToHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function sha256(text: string): Promise<string> {
  return bytesToHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** 256 random bits, URL-safe. */
export function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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
  opts: { typed: unknown; joinCode: string | undefined; ip: string; label: string | null; now?: Date },
): Promise<Result<{ token: string; expiresAt: string }>> {
  const now = opts.now ?? new Date();
  const check = await checkSecret(store, 'join', opts.typed, opts.joinCode, opts.ip, now);
  if (!check.ok) return check;
  const token = newToken();
  const expiresAt = addMs(now, SESSION_DAYS * 86_400_000);
  await store.createSession(await sha256(token), expiresAt, opts.label);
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
  const mentor = s.mentorUntil !== null && s.mentorUntil > now.toISOString();
  return { role: mentor ? 'mentor' : 'member', mentorUntil: mentor ? s.mentorUntil : null };
}

/** Mentor PIN typed on a joined phone → mentor for MENTOR_HOURS. */
export async function unlockMentor(
  store: AuthStore,
  opts: { token: string | undefined; typed: unknown; mentorPin: string | undefined; ip: string; now?: Date },
): Promise<Result<{ mentorUntil: string }>> {
  const now = opts.now ?? new Date();
  if (!(await whoIs(store, opts.token, now))) return { ok: false, status: 401, error: 'Join the team on this phone first.' };
  const check = await checkSecret(store, 'pin', opts.typed, opts.mentorPin, opts.ip, now);
  if (!check.ok) return check;
  const mentorUntil = addMs(now, MENTOR_HOURS * 3_600_000);
  await store.setMentorUntil(await sha256(opts.token!), mentorUntil);
  return { ok: true, mentorUntil };
}

export async function lockMentor(store: AuthStore, token: string | undefined): Promise<void> {
  if (token) await store.setMentorUntil(await sha256(token), null);
}

export async function signOut(store: AuthStore, token: string | undefined): Promise<void> {
  if (token) await store.deleteSession(await sha256(token));
}
