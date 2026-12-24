/**
 * Alumni routes (docs/alumni.md). The field rules are in src/shared/alumni.ts; this file reads and writes D1.
 *
 * - /api/alumni/*: open to any browser, because alumni don't join the team. Signing in here sets its own cookie
 *   (st_alumni) that opens only the person's own alumni entry and the alumni board, never anything of the team's.
 * - /api/alumni/board: the alumni list, for a joined team phone or a signed-in alumnus.
 * - /api/admin/alumni/*: mentors (the team middleware in index.ts checks that before these run).
 */
import type { Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { ATTEMPT_LIMIT, ATTEMPT_WINDOW_SECONDS, newPin, newToken, sameSecret, sha256, type AttemptKind, type AuthStore, type Who } from './auth';
import { issues } from '../shared/roster';
import {
  ItemPatchSchema,
  ItemSchema,
  PinChangeSchema,
  ProfilePatchSchema,
  SignInSchema,
  sortItems,
  StartSchema,
  type AlumniItem,
  type AlumniPerson,
  type AlumniStatus,
} from '../shared/alumni';

export const ALUMNI_COOKIE = 'st_alumni';
export const ALUMNI_SESSION_DAYS = 60;

type AppEnv = { Bindings: { DB: D1Database }; Variables: { who: Who } };
type C = Context<AppEnv>;
type Status = 400 | 401 | 403 | 404 | 409 | 429 | 503;

export interface AlumniDeps {
  /** The alumni code, from the Worker secret named in the config (undefined: not set up). */
  code: (c: C) => string | undefined;
  /** The team sign-in, for the board (null: this browser hasn't joined the team). */
  teamWho: (c: C) => Promise<Who | null>;
  store: (c: C) => AuthStore;
  ip: (c: C) => string;
}

const fail = (c: C, status: Status, error: string) => c.json({ ok: false, error }, status);
const invalid = (c: C, e: Parameters<typeof issues>[0]) => c.json({ ok: false, errors: issues(e) }, 400);
async function body(c: C): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}
const now = () => new Date().toISOString();
export const alumniPinHash = (id: number, pin: string) => sha256(`alumni:${id}:${pin.trim()}`);
const TOO_MANY = `Too many wrong tries. Wait ${ATTEMPT_WINDOW_SECONDS / 60} minutes and try again.`;
const NAME_TAKEN = 'Someone is already listed with that name. If it’s you, sign in with your PIN instead (a mentor can reset a forgotten PIN), or add a last initial.';

type PersonRow = {
  id: number;
  name: string;
  gradYear: number | null;
  teamYears: string | null;
  teamRoles: string | null;
  message: string | null;
  status: AlumniStatus;
  updatedAt: string;
};
const PERSON_COLS = `id, name, grad_year AS gradYear, team_years AS teamYears, team_roles AS teamRoles, message, status, updated_at AS updatedAt`;
const ITEM_COLS = `id, alumni_id AS alumniId, kind, title, place, start_year AS startYear, end_year AS endYear, detail, url`;

/** People with their items, in one query each. */
async function withItems(db: D1Database, people: PersonRow[]): Promise<AlumniPerson[]> {
  if (!people.length) return [];
  const ids = people.map((p) => p.id);
  const { results } = await db
    .prepare(`SELECT ${ITEM_COLS} FROM alumni_items WHERE alumni_id IN (${ids.map(() => '?').join(',')})`)
    .bind(...ids)
    .all<AlumniItem & { alumniId: number }>();
  return people.map((p) => ({
    ...p,
    items: sortItems(results.filter((i) => i.alumniId === p.id).map(({ alumniId: _, ...i }) => i)),
  }));
}
async function person(db: D1Database, id: number): Promise<AlumniPerson | null> {
  const row = await db.prepare(`SELECT ${PERSON_COLS} FROM alumni WHERE id = ?`).bind(id).first<PersonRow>();
  return row ? (await withItems(db, [row]))[0] : null;
}
const touch = (db: D1Database, id: number) => db.prepare('UPDATE alumni SET updated_at = ? WHERE id = ?').bind(now(), id).run();
const isUniqueError = (e: unknown) => /UNIQUE/i.test(String(e));

/** Counts wrong tries per IP and kind, as team sign-in does. */
async function limited(deps: AlumniDeps, c: C, kind: AttemptKind): Promise<boolean> {
  const s = deps.store(c);
  return (await s.failures(deps.ip(c), kind, Math.floor(Date.now() / 1000), ATTEMPT_WINDOW_SECONDS)) >= ATTEMPT_LIMIT;
}
async function wrong(deps: AlumniDeps, c: C, kind: AttemptKind, error: string) {
  const n = await deps.store(c).recordFailure(deps.ip(c), kind, Math.floor(Date.now() / 1000), ATTEMPT_WINDOW_SECONDS);
  return n >= ATTEMPT_LIMIT ? fail(c, 429, TOO_MANY) : fail(c, 401, error);
}

async function startSession(c: C, alumniId: number) {
  const token = newToken();
  const expires = new Date(Date.now() + ALUMNI_SESSION_DAYS * 86_400_000);
  await c.env.DB.prepare('INSERT INTO alumni_sessions (token_hash, alumni_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), alumniId, expires.toISOString())
    .run();
  setCookie(c, ALUMNI_COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', expires });
}

/** The signed-in alumnus's id and session hash, or null. */
async function signedIn(c: C): Promise<{ id: number; hash: string } | null> {
  const token = getCookie(c, ALUMNI_COOKIE);
  if (!token) return null;
  const hash = await sha256(token);
  const row = await c.env.DB.prepare('SELECT alumni_id AS id, expires_at AS expiresAt FROM alumni_sessions WHERE token_hash = ?')
    .bind(hash)
    .first<{ id: number; expiresAt: string }>();
  if (!row) return null;
  if (row.expiresAt <= now()) {
    await c.env.DB.prepare('DELETE FROM alumni_sessions WHERE token_hash = ?').bind(hash).run();
    return null;
  }
  return { id: row.id, hash };
}

export function registerAlumniRoutes(app: Hono<AppEnv>, deps: AlumniDeps) {
  // ------------------------------------------------------------ the alumni entry page (no team sign-in)

  /** Whether the code is set up, and who is signed in here (null: nobody). */
  app.get('/api/alumni/me', async (c) => {
    const me = await signedIn(c);
    return c.json({ ok: true, codeSet: Boolean(deps.code(c)), person: me ? await person(c.env.DB, me.id) : null });
  });

  /** First visit: the alumni code, a name and a PIN they choose → their entry, signed in. */
  app.post('/api/alumni/start', async (c) => {
    const actual = deps.code(c);
    if (!actual) return fail(c, 503, 'The alumni code has not been set up yet. Ask a mentor.');
    if (await limited(deps, c, 'alumni-code')) return fail(c, 429, TOO_MANY);
    const raw = (await body(c)) as Record<string, unknown> | null;
    if (typeof raw?.code !== 'string' || !raw.code.trim()) return fail(c, 400, 'Type the alumni code first.');
    if (!(await sameSecret(raw.code, actual))) return wrong(deps, c, 'alumni-code', 'That alumni code is not right.');
    await deps.store(c).clearFailures(deps.ip(c), 'alumni-code');

    const p = StartSchema.safeParse(raw);
    if (!p.success) return invalid(c, p.error);
    let id: number;
    try {
      const row = await c.env.DB.prepare('INSERT INTO alumni (name, grad_year) VALUES (?, ?) RETURNING id')
        .bind(p.data.name, p.data.gradYear)
        .first<{ id: number }>();
      id = row!.id;
    } catch (e) {
      if (isUniqueError(e)) return fail(c, 409, NAME_TAKEN);
      throw e;
    }
    await c.env.DB.prepare('UPDATE alumni SET pin_hash = ? WHERE id = ?').bind(await alumniPinHash(id, p.data.pin), id).run();
    await startSession(c, id);
    return c.json({ ok: true, person: await person(c.env.DB, id) }, 201);
  });

  /** Later visits: their name and their own PIN. */
  app.post('/api/alumni/signin', async (c) => {
    if (await limited(deps, c, 'alumni-pin')) return fail(c, 429, TOO_MANY);
    const p = SignInSchema.safeParse(await body(c));
    if (!p.success) return fail(c, 400, 'Type your name and your PIN.');
    const row = await c.env.DB.prepare('SELECT id, pin_hash AS pinHash FROM alumni WHERE name = ? COLLATE NOCASE')
      .bind(p.data.name)
      .first<{ id: number; pinHash: string | null }>();
    // Same answer for an unknown name and a wrong PIN, so names can't be fished for.
    if (!row?.pinHash || !(await sameSecret(await alumniPinHash(row.id, p.data.pin), row.pinHash))) {
      return wrong(deps, c, 'alumni-pin', 'That name and PIN don’t match.');
    }
    await deps.store(c).clearFailures(deps.ip(c), 'alumni-pin');
    await startSession(c, row.id);
    return c.json({ ok: true, person: await person(c.env.DB, row.id) });
  });

  app.post('/api/alumni/signout', async (c) => {
    const me = await signedIn(c);
    if (me) await c.env.DB.prepare('DELETE FROM alumni_sessions WHERE token_hash = ?').bind(me.hash).run();
    deleteCookie(c, ALUMNI_COOKIE, { path: '/', secure: true });
    return c.json({ ok: true });
  });

  /** Their own profile. */
  app.patch('/api/alumni/me', async (c) => {
    const me = await signedIn(c);
    if (!me) return fail(c, 401, 'Sign in with your name and PIN first.');
    const p = ProfilePatchSchema.safeParse(await body(c));
    if (!p.success) return invalid(c, p.error);
    const cols: Record<string, string> = { name: 'name', gradYear: 'grad_year', teamYears: 'team_years', teamRoles: 'team_roles', message: 'message' };
    const sets = Object.entries(p.data).filter(([k, v]) => k in cols && v !== undefined);
    if (sets.length) {
      try {
        await c.env.DB.prepare(`UPDATE alumni SET ${sets.map(([k]) => `${cols[k]} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
          .bind(...sets.map(([, v]) => v), now(), me.id)
          .run();
      } catch (e) {
        if (isUniqueError(e)) return fail(c, 409, 'Someone is already listed with that name. Try adding a last initial.');
        throw e;
      }
    }
    return c.json({ ok: true, person: await person(c.env.DB, me.id) });
  });

  /** Another school, job, hobby… */
  app.post('/api/alumni/me/items', async (c) => {
    const me = await signedIn(c);
    if (!me) return fail(c, 401, 'Sign in with your name and PIN first.');
    const p = ItemSchema.safeParse(await body(c));
    if (!p.success) return invalid(c, p.error);
    const { count } = (await c.env.DB.prepare('SELECT COUNT(*) AS count FROM alumni_items WHERE alumni_id = ?').bind(me.id).first<{ count: number }>())!;
    if (count >= 100) return fail(c, 409, 'That’s 100 items already. Remove some old ones first.');
    const i = p.data;
    const row = await c.env.DB.prepare(
      'INSERT INTO alumni_items (alumni_id, kind, title, place, start_year, end_year, detail, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
    )
      .bind(me.id, i.kind, i.title, i.place, i.startYear, i.endYear, i.detail, i.url)
      .first<{ id: number }>();
    await touch(c.env.DB, me.id);
    return c.json({ ok: true, id: row!.id, person: await person(c.env.DB, me.id) }, 201);
  });

  app.patch('/api/alumni/me/items/:id', async (c) => {
    const me = await signedIn(c);
    if (!me) return fail(c, 401, 'Sign in with your name and PIN first.');
    const p = ItemPatchSchema.safeParse(await body(c));
    if (!p.success) return invalid(c, p.error);
    const old = await c.env.DB.prepare('SELECT start_year AS startYear, end_year AS endYear FROM alumni_items WHERE id = ? AND alumni_id = ?')
      .bind(Number(c.req.param('id')), me.id)
      .first<{ startYear: number | null; endYear: number | null }>();
    if (!old) return fail(c, 404, 'No such item on your entry.');
    const start = p.data.startYear !== undefined ? p.data.startYear : old.startYear;
    const end = p.data.endYear !== undefined ? p.data.endYear : old.endYear;
    if (start && end && end < start) return fail(c, 400, 'The end year is before the start year.');
    const cols: Record<string, string> = { title: 'title', place: 'place', startYear: 'start_year', endYear: 'end_year', detail: 'detail', url: 'url' };
    const sets = Object.entries(p.data).filter(([k, v]) => k in cols && v !== undefined);
    if (sets.length) {
      await c.env.DB.prepare(`UPDATE alumni_items SET ${sets.map(([k]) => `${cols[k]} = ?`).join(', ')} WHERE id = ? AND alumni_id = ?`)
        .bind(...sets.map(([, v]) => v), Number(c.req.param('id')), me.id)
        .run();
      await touch(c.env.DB, me.id);
    }
    return c.json({ ok: true, person: await person(c.env.DB, me.id) });
  });

  app.delete('/api/alumni/me/items/:id', async (c) => {
    const me = await signedIn(c);
    if (!me) return fail(c, 401, 'Sign in with your name and PIN first.');
    const r = await c.env.DB.prepare('DELETE FROM alumni_items WHERE id = ? AND alumni_id = ?').bind(Number(c.req.param('id')), me.id).run();
    if (!r.meta.changes) return fail(c, 404, 'No such item on your entry.');
    await touch(c.env.DB, me.id);
    return c.json({ ok: true, person: await person(c.env.DB, me.id) });
  });

  /** A new PIN of their choosing. Other browsers signed in as them are signed out. */
  app.post('/api/alumni/me/pin', async (c) => {
    const me = await signedIn(c);
    if (!me) return fail(c, 401, 'Sign in with your name and PIN first.');
    if (await limited(deps, c, 'alumni-pin')) return fail(c, 429, TOO_MANY);
    const p = PinChangeSchema.safeParse(await body(c));
    if (!p.success) return invalid(c, p.error);
    const row = await c.env.DB.prepare('SELECT pin_hash AS pinHash FROM alumni WHERE id = ?').bind(me.id).first<{ pinHash: string | null }>();
    if (!row?.pinHash || !(await sameSecret(await alumniPinHash(me.id, p.data.current), row.pinHash))) {
      return wrong(deps, c, 'alumni-pin', 'Your current PIN is not right.');
    }
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE alumni SET pin_hash = ? WHERE id = ?').bind(await alumniPinHash(me.id, p.data.next), me.id),
      c.env.DB.prepare('DELETE FROM alumni_sessions WHERE alumni_id = ? AND token_hash != ?').bind(me.id, me.hash),
    ]);
    return c.json({ ok: true });
  });

  /** The alumni board: entries a mentor has let through, for a joined team phone or a signed-in alumnus. */
  app.get('/api/alumni/board', async (c) => {
    const me = await signedIn(c);
    const team = me ? null : await deps.teamWho(c);
    if (!me && !team) return fail(c, 401, 'Join the team on this phone, or sign in as an alumnus, to see the alumni.');
    const { results } = await c.env.DB.prepare(`SELECT ${PERSON_COLS} FROM alumni WHERE status = 'shown' ORDER BY grad_year DESC, name COLLATE NOCASE`).all<PersonRow>();
    return c.json({ ok: true, people: await withItems(c.env.DB, results), meId: me?.id ?? null });
  });

  // ------------------------------------------------------------ mentors

  app.get('/api/admin/alumni', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT ${PERSON_COLS} FROM alumni ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'shown' THEN 1 ELSE 2 END, grad_year DESC, name COLLATE NOCASE`,
    ).all<PersonRow>();
    return c.json({ ok: true, people: await withItems(c.env.DB, results) });
  });

  /** Show (approve), hide, or put back to pending. */
  app.patch('/api/admin/alumni/:id', async (c) => {
    const raw = (await body(c)) as { status?: unknown } | null;
    if (raw?.status !== 'shown' && raw?.status !== 'hidden' && raw?.status !== 'pending') return fail(c, 400, 'status must be shown, hidden or pending.');
    const r = await c.env.DB.prepare('UPDATE alumni SET status = ? WHERE id = ?').bind(raw.status, Number(c.req.param('id'))).run();
    if (!r.meta.changes) return fail(c, 404, 'No such alumnus.');
    return c.json({ ok: true, status: raw.status });
  });

  /** A forgotten PIN: a new random one, shown to the mentor once. Their browsers are signed out. */
  app.post('/api/admin/alumni/:id/pin', async (c) => {
    const id = Number(c.req.param('id'));
    if (!(await c.env.DB.prepare('SELECT id FROM alumni WHERE id = ?').bind(id).first())) return fail(c, 404, 'No such alumnus.');
    const pin = newPin();
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE alumni SET pin_hash = ? WHERE id = ?').bind(await alumniPinHash(id, pin), id),
      c.env.DB.prepare('DELETE FROM alumni_sessions WHERE alumni_id = ?').bind(id),
    ]);
    return c.json({ ok: true, pin });
  });

  /** Removes an item someone shouldn't have posted. */
  app.delete('/api/admin/alumni/items/:id', async (c) => {
    const r = await c.env.DB.prepare('DELETE FROM alumni_items WHERE id = ?').bind(Number(c.req.param('id'))).run();
    if (!r.meta.changes) return fail(c, 404, 'No such item.');
    return c.json({ ok: true });
  });

  /** Removes an entry entirely (spam, or someone who asks to be taken off). */
  app.delete('/api/admin/alumni/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const results = await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM alumni_sessions WHERE alumni_id = ?').bind(id),
      c.env.DB.prepare('DELETE FROM alumni_items WHERE alumni_id = ?').bind(id),
      c.env.DB.prepare('DELETE FROM alumni WHERE id = ?').bind(id),
    ]);
    if (!results[2].meta.changes) return fail(c, 404, 'No such alumnus.');
    return c.json({ ok: true });
  });
}
