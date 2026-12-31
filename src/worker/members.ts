/**
 * Team member profiles (docs/team.md). The rules are in src/shared/members.ts; this file reads and writes D1.
 *
 * Every route needs a joined team phone (the /api/* middleware in index.ts). A member edits their own profile while
 * their personal PIN is on ("who's at the keyboard"). /api/admin/members/* is for mentors. When someone leaves the team,
 * a mentor moves them to alumni: their profile becomes a pending alumni entry, with a one-time alumni PIN.
 */
import type { Team } from './teams';
import type { Context, Hono } from 'hono';
import { newPin, newToken, type Who } from './auth';
import { alumniPinHash, MAX_ALUMNI_PHOTO_BYTES, parseSeasons, PHOTO_TYPES } from './alumni';
import { issues } from '../shared/roster';
import { MemberItemPatchSchema, MemberItemSchema, MemberProfileSchema, ToAlumniSchema, type MemberItem, type MemberProfile, type ProfileStatus } from '../shared/members';

type AppEnv = { Bindings: { DB: D1Database; MEDIA?: R2Bucket }; Variables: { who: Who; team: Team } };
type C = Context<AppEnv>;
type Status = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 503;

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
const NEED_PIN = 'Type your own PIN first, so ShopTalk knows whose profile this is.';

type Row = {
  id: number;
  name: string;
  role: 'student' | 'mentor';
  teamRole: string | null;
  seasons: string | null;
  fllYears: string | null;
  futurePlans: string | null;
  photoKey: string | null;
  photoOk: number | null;
  status: ProfileStatus | null;
  updatedAt: string | null;
};
const SELECT = `SELECT r.id, r.name, r.role, p.team_role AS teamRole, p.seasons, p.fll_years AS fllYears, p.future_plans AS futurePlans,
  p.photo_key AS photoKey, p.photo_ok AS photoOk, p.status, p.updated_at AS updatedAt
  FROM roster r LEFT JOIN member_profiles p ON p.roster_id = r.id`;
/** The team page sees approved pictures only; the person and mentors see theirs either way. */
type Viewer = 'team' | 'self' | 'mentor';

async function withItems(db: D1Database, rows: Row[], viewer: Viewer): Promise<MemberProfile[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const { results } = await db
    .prepare(`SELECT id, roster_id AS rosterId, title, detail FROM member_items WHERE roster_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`)
    .bind(...ids)
    .all<MemberItem & { rosterId: number }>();
  return rows.map(({ photoKey, photoOk, seasons, ...r }) => ({
    ...r,
    seasons: parseSeasons(seasons ?? '[]'),
    photo: photoKey && (photoOk || viewer !== 'team') ? `/api/members/photo/${r.id}?v=${photoKey.split('/').pop()}` : null,
    photoOk: Boolean(photoKey && photoOk),
    items: results.filter((i) => i.rosterId === r.id).map(({ rosterId: _, ...i }) => i),
  }));
}
async function profile(db: D1Database, id: number, viewer: Viewer): Promise<MemberProfile | null> {
  const row = await db.prepare(`${SELECT} WHERE r.id = ? AND r.active = 1`).bind(id).first<Row>();
  return row ? (await withItems(db, [row], viewer))[0] : null;
}
/** Makes the profile row on the first save; a new profile waits for a mentor. */
const ensure = (db: D1Database, id: number) => db.prepare('INSERT OR IGNORE INTO member_profiles (roster_id) VALUES (?)').bind(id).run();
const touch = (db: D1Database, id: number) => db.prepare('UPDATE member_profiles SET updated_at = ? WHERE roster_id = ?').bind(now(), id).run();
const me = (c: C) => c.get('who').person?.id ?? null;

async function removePhoto(c: C, id: number) {
  const row = await c.env.DB.prepare('SELECT photo_key AS key FROM member_profiles WHERE roster_id = ?').bind(id).first<{ key: string | null }>();
  if (!row?.key) return;
  await c.env.MEDIA?.delete(row.key);
  await c.env.DB.prepare('UPDATE member_profiles SET photo_key = NULL, photo_type = NULL, photo_ok = 0, updated_at = ? WHERE roster_id = ?').bind(now(), id).run();
}

export function registerMemberRoutes(app: Hono<AppEnv>) {
  /** The team page: profiles a mentor has shown, plus your own (as you see it) when your PIN is on. */
  app.get('/api/members', async (c) => {
    const { results } = await c.env.DB.prepare(`${SELECT} WHERE r.team_id = ? AND r.active = 1 AND p.status = 'shown' ORDER BY r.name COLLATE NOCASE`).bind(c.get('who').team).all<Row>();
    const id = me(c);
    return c.json({ ok: true, people: await withItems(c.env.DB, results, 'team'), mine: id ? await profile(c.env.DB, id, 'self') : null });
  });

  app.get('/api/members/me', async (c) => {
    const id = me(c);
    if (!id) return fail(c, 401, NEED_PIN);
    return c.json({ ok: true, profile: await profile(c.env.DB, id, 'self') });
  });

  app.patch('/api/members/me', async (c) => {
    const id = me(c);
    if (!id) return fail(c, 401, NEED_PIN);
    const raw = await body(c);
    const p = MemberProfileSchema.safeParse(raw);
    if (!p.success) return invalid(c, p.error);
    const cols: Record<string, string> = { teamRole: 'team_role', seasons: 'seasons', fllYears: 'fll_years', futurePlans: 'future_plans' };
    const sets = Object.entries(p.data)
      .filter(([k, v]) => k in cols && v !== undefined && (k !== 'seasons' || Array.isArray((raw as { seasons?: unknown })?.seasons)))
      .map(([k, v]) => [k, k === 'seasons' ? JSON.stringify(v) : v] as const);
    await ensure(c.env.DB, id);
    if (sets.length) {
      await c.env.DB.prepare(`UPDATE member_profiles SET ${sets.map(([k]) => `${cols[k]} = ?`).join(', ')}, updated_at = ? WHERE roster_id = ?`)
        .bind(...sets.map(([, v]) => v), now(), id)
        .run();
    }
    return c.json({ ok: true, profile: await profile(c.env.DB, id, 'self') });
  });

  app.post('/api/members/me/items', async (c) => {
    const id = me(c);
    if (!id) return fail(c, 401, NEED_PIN);
    const p = MemberItemSchema.safeParse(await body(c));
    if (!p.success) return invalid(c, p.error);
    const { count } = (await c.env.DB.prepare('SELECT COUNT(*) AS count FROM member_items WHERE roster_id = ?').bind(id).first<{ count: number }>())!;
    if (count >= 50) return fail(c, 409, 'That’s 50 already. Remove some first.');
    await ensure(c.env.DB, id);
    await c.env.DB.prepare('INSERT INTO member_items (roster_id, title, detail) VALUES (?, ?, ?)').bind(id, p.data.title, p.data.detail).run();
    await touch(c.env.DB, id);
    return c.json({ ok: true, profile: await profile(c.env.DB, id, 'self') }, 201);
  });

  app.patch('/api/members/me/items/:item', async (c) => {
    const id = me(c);
    if (!id) return fail(c, 401, NEED_PIN);
    const p = MemberItemPatchSchema.safeParse(await body(c));
    if (!p.success) return invalid(c, p.error);
    const sets = Object.entries(p.data).filter(([k, v]) => (k === 'title' || k === 'detail') && v !== undefined);
    if (sets.length) {
      const r = await c.env.DB.prepare(`UPDATE member_items SET ${sets.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ? AND roster_id = ?`)
        .bind(...sets.map(([, v]) => v), Number(c.req.param('item')), id)
        .run();
      if (!r.meta.changes) return fail(c, 404, 'No such item on your profile.');
      await touch(c.env.DB, id);
    }
    return c.json({ ok: true, profile: await profile(c.env.DB, id, 'self') });
  });

  app.delete('/api/members/me/items/:item', async (c) => {
    const id = me(c);
    if (!id) return fail(c, 401, NEED_PIN);
    const r = await c.env.DB.prepare('DELETE FROM member_items WHERE id = ? AND roster_id = ?').bind(Number(c.req.param('item')), id).run();
    if (!r.meta.changes) return fail(c, 404, 'No such item on your profile.');
    await touch(c.env.DB, id);
    return c.json({ ok: true, profile: await profile(c.env.DB, id, 'self') });
  });

  /** A new or changed picture. It waits for a mentor before the team sees it. */
  app.put('/api/members/me/photo', async (c) => {
    const id = me(c);
    if (!id) return fail(c, 401, NEED_PIN);
    if (!c.env.MEDIA) return fail(c, 503, 'Picture storage isn’t set up on this ShopTalk.');
    const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const kind = PHOTO_TYPES[type];
    if (!kind) return fail(c, 415, 'Send a JPEG, PNG or WebP picture.');
    if (Number(c.req.header('content-length') ?? 0) > MAX_ALUMNI_PHOTO_BYTES) return fail(c, 413, 'That picture is too large (max 3 MB).');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.byteLength > MAX_ALUMNI_PHOTO_BYTES) return fail(c, 413, 'That picture is too large (max 3 MB).');
    if (bytes.byteLength < 12 || !kind.magic(bytes)) return fail(c, 415, 'That file isn’t a picture ShopTalk can show.');
    await ensure(c.env.DB, id);
    const old = await c.env.DB.prepare('SELECT photo_key AS key FROM member_profiles WHERE roster_id = ?').bind(id).first<{ key: string | null }>();
    const key = `members/${id}/${newToken().slice(0, 16)}.${kind.ext}`;
    await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: type } });
    await c.env.DB.prepare('UPDATE member_profiles SET photo_key = ?, photo_type = ?, photo_ok = 0, updated_at = ? WHERE roster_id = ?').bind(key, type, now(), id).run();
    if (old?.key) await c.env.MEDIA.delete(old.key);
    return c.json({ ok: true, profile: await profile(c.env.DB, id, 'self') });
  });

  app.delete('/api/members/me/photo', async (c) => {
    const id = me(c);
    if (!id) return fail(c, 401, NEED_PIN);
    await removePhoto(c, id);
    return c.json({ ok: true, profile: await profile(c.env.DB, id, 'self') });
  });

  /** A picture: for its owner, a mentor, or the team once a mentor approved it and showed the profile. */
  app.get('/api/members/photo/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const row = await c.env.DB.prepare(
      'SELECT p.photo_key AS key, p.photo_type AS type, p.photo_ok AS ok, p.status, r.active FROM member_profiles p JOIN roster r ON r.id = p.roster_id WHERE p.roster_id = ?',
    )
      .bind(id)
      .first<{ key: string | null; type: string | null; ok: number; status: ProfileStatus; active: number }>();
    if (!row?.key || !c.env.MEDIA) return fail(c, 404, 'No picture.');
    const who = c.get('who');
    const allowed = who.person?.id === id || who.role === 'mentor' || (row.ok === 1 && row.status === 'shown' && row.active === 1);
    if (!allowed) return fail(c, 404, 'No picture.');
    const obj = await c.env.MEDIA.get(row.key);
    if (!obj) return fail(c, 404, 'No picture.');
    return new Response(obj.body, {
      headers: { 'content-type': row.type ?? 'image/jpeg', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' },
    });
  });

  // ------------------------------------------------------------ mentors

  /** Everyone active on the roster, with their profile (or none yet). */
  app.get('/api/admin/members', async (c) => {
    const { results } = await c.env.DB.prepare(
      `${SELECT} WHERE r.team_id = ? AND r.active = 1 ORDER BY CASE p.status WHEN 'pending' THEN 0 WHEN 'shown' THEN 1 WHEN 'hidden' THEN 2 ELSE 3 END, r.name COLLATE NOCASE`,
    )
      .bind(c.get('who').team)
      .all<Row>();
    return c.json({ ok: true, people: await withItems(c.env.DB, results, 'mentor') });
  });

  app.patch('/api/admin/members/:id', async (c) => {
    const raw = (await body(c)) as { status?: unknown } | null;
    if (raw?.status !== 'shown' && raw?.status !== 'hidden' && raw?.status !== 'pending') return fail(c, 400, 'status must be shown, hidden or pending.');
    const r = await c.env.DB.prepare('UPDATE member_profiles SET status = ? WHERE roster_id = ?').bind(raw.status, Number(c.req.param('id'))).run();
    if (!r.meta.changes) return fail(c, 404, 'They haven’t started a profile.');
    return c.json({ ok: true, status: raw.status });
  });

  app.patch('/api/admin/members/:id/photo', async (c) => {
    const raw = (await body(c)) as { ok?: unknown } | null;
    if (typeof raw?.ok !== 'boolean') return fail(c, 400, 'Send { ok: true } or { ok: false }.');
    const r = await c.env.DB.prepare('UPDATE member_profiles SET photo_ok = ? WHERE roster_id = ? AND photo_key IS NOT NULL')
      .bind(raw.ok ? 1 : 0, Number(c.req.param('id')))
      .run();
    if (!r.meta.changes) return fail(c, 404, 'No such picture.');
    return c.json({ ok: true });
  });

  app.delete('/api/admin/members/:id/photo', async (c) => {
    await removePhoto(c, Number(c.req.param('id')));
    return c.json({ ok: true });
  });

  /**
   * Someone left the team (graduated, moved away…): their profile becomes a pending alumni entry with a one-time alumni
   * PIN for the mentor to hand over. They come off the active roster and their personal PIN stops working; their old
   * notes and quests keep their name.
   */
  app.post('/api/admin/members/:id/to-alumni', async (c) => {
    const id = Number(c.req.param('id'));
    const p = ToAlumniSchema.safeParse(await body(c));
    if (!p.success) return invalid(c, p.error);
    const row = await c.env.DB.prepare(`${SELECT} WHERE r.id = ? AND r.active = 1`).bind(id).first<Row>();
    if (!row) return fail(c, 404, 'No one active on the roster with that id.');
    const items = (await withItems(c.env.DB, [row], 'mentor'))[0].items;

    let alumniId: number;
    try {
      const made = await c.env.DB.prepare(
        "INSERT INTO alumni (name, grad_year, team_roles, fll_years, seasons, status) VALUES (?, ?, ?, ?, ?, 'pending') RETURNING id",
      )
        .bind(row.name, p.data.gradYear, row.teamRole, row.fllYears, row.seasons ?? '[]')
        .first<{ id: number }>();
      alumniId = made!.id;
    } catch (e) {
      if (/UNIQUE/i.test(String(e))) return fail(c, 409, `There is already an alumni entry named ${row.name}. Rename them on the roster first, e.g. add a last initial.`);
      throw e;
    }

    const pin = newPin();
    const stmts = [
      c.env.DB.prepare('UPDATE alumni SET pin_hash = ? WHERE id = ?').bind(await alumniPinHash(alumniId, pin), alumniId),
      ...items.map((i) => c.env.DB.prepare("INSERT INTO alumni_items (alumni_id, kind, title, detail) VALUES (?, 'hobby', ?, ?)").bind(alumniId, i.title, i.detail)),
      ...(row.futurePlans
        ? [c.env.DB.prepare("INSERT INTO alumni_items (alumni_id, kind, title, detail) VALUES (?, 'other', 'Plans when I left the team', ?)").bind(alumniId, row.futurePlans)]
        : []),
      c.env.DB.prepare("UPDATE roster SET active = 0, pin_hash = NULL, areas = '[]', left_at = ?, left_reason = ?, alumni_id = ? WHERE id = ?").bind(now(), p.data.reason, alumniId, id),
      c.env.DB.prepare('UPDATE sessions SET access_person = NULL, access_until = NULL WHERE access_person = ?').bind(id),
    ];
    await c.env.DB.batch(stmts);

    // The picture moves too, keeping its approval.
    if (row.photoKey && c.env.MEDIA) {
      const obj = await c.env.MEDIA.get(row.photoKey);
      if (obj) {
        const ext = row.photoKey.split('.').pop() ?? 'jpg';
        const key = `alumni/${alumniId}/${newToken().slice(0, 16)}.${ext}`;
        const type = obj.httpMetadata?.contentType ?? 'image/jpeg';
        await c.env.MEDIA.put(key, await obj.arrayBuffer(), { httpMetadata: { contentType: type } });
        await c.env.DB.prepare('UPDATE alumni SET photo_key = ?, photo_type = ?, photo_ok = ? WHERE id = ?').bind(key, type, row.photoOk ? 1 : 0, alumniId).run();
      }
      await c.env.MEDIA.delete(row.photoKey);
    }
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM member_items WHERE roster_id = ?').bind(id),
      c.env.DB.prepare('DELETE FROM member_profiles WHERE roster_id = ?').bind(id),
    ]);
    return c.json({ ok: true, alumniId, name: row.name, pin });
  });
}
