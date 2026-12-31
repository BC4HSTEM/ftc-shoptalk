/**
 * Team routes (docs/teams.md):
 * - GET  /api/teams               open: active teams' names, colours and logos, for the team picker on a new device
 * - GET  /api/teams/:id/logo      open: a team's logo (?v= the version in its link: a new one for every upload)
 * - POST /api/team                program admins (mentor PIN): switch this device to another team
 * - /api/admin/teams...           program admins: add a team, edit its settings in a form, upload its logo
 *
 * The home team's settings live in shoptalk.config.json, so the editor shows them but doesn't change them.
 */
import type { Context, Hono } from 'hono';
import { ConfigError, loadConfig } from '../shared/config/load';
import type { ResolvedConfig } from '../shared/config/schema';
import { configFromForm, formFromConfig, KITS, SEASON_NAMES, starterForm, TeamFormSchema } from '../shared/kits';
import { HOME_TEAM, TeamIdSchema, teamIdFrom } from '../shared/teams';
import { issues } from '../shared/roster';
import { seasonFor } from '../shared/season';
import { sha256, type AuthStore, type Who } from './auth';
import { allTeams, forgetTeams, logoVersion, summary, teamById, type Team } from './teams';

type AppEnv = { Bindings: { DB: D1Database; MEDIA?: R2Bucket }; Variables: { who: Who; team: Team } };
type C = Context<AppEnv>;

const MAX_LOGO_BYTES = 1024 * 1024;
const LOGO_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

const fail = (c: C, status: 400 | 403 | 404 | 409 | 413 | 415 | 501, error: string) => c.json({ ok: false, error }, status);
async function body(c: C): Promise<Record<string, unknown> | null> {
  try {
    const b = await c.req.json();
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Program admins: phones unlocked with the mentor PIN. */
const isAdmin = (c: C) => Boolean((c.get('who') as Who | undefined)?.admin);

export function registerTeamRoutes(
  app: Hono<AppEnv>,
  opts: { home: ResolvedConfig; store: (c: C) => AuthStore; token: (c: C) => string | undefined },
) {
  const { home } = opts;

  app.get('/api/teams', async (c) => {
    const teams = [...(await allTeams(c.env.DB, home)).values()].filter((t) => t.active);
    c.header('cache-control', 'public, max-age=60');
    return c.json({ ok: true, teams: teams.map(summary) });
  });

  app.get('/api/teams/:id/logo', async (c) => {
    const row = await c.env.DB.prepare('SELECT logo_key AS key, logo_type AS type FROM teams WHERE id = ?').bind(c.req.param('id')).first<{ key: string | null; type: string | null }>();
    if (!row?.key || !c.env.MEDIA) return fail(c, 404, 'No logo.');
    const obj = await c.env.MEDIA.get(row.key);
    if (!obj) return fail(c, 404, 'No logo.');
    // A link with the current version (summary() adds it) never changes, so browsers may keep it; any other is short-lived.
    const current = c.req.query('v') !== undefined && c.req.query('v') === logoVersion(row.key);
    return new Response(obj.body, {
      headers: {
        'content-type': row.type ?? 'image/png',
        'cache-control': current ? 'public, max-age=31536000, immutable' : 'public, max-age=60',
        // An SVG logo must never run script.
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
        'x-content-type-options': 'nosniff',
      },
    });
  });

  /** Program admins: work on another team from this device. A student signed in here is signed out (they belong to the old team). */
  app.post('/api/team', async (c) => {
    if (!isAdmin(c)) return fail(c, 403, 'Only program admins can switch teams. On a team device, join again to pick another team.');
    const b = await body(c);
    const t = await teamById(c.env.DB, home, typeof b?.team === 'string' ? b.team : '');
    if (!t || !t.active) return fail(c, 404, 'No such team.');
    await opts.store(c).setTeam(await sha256(opts.token(c) ?? ''), t.id);
    return c.json({ ok: true, team: summary(t) });
  });

  // ------------------------------------------------------------ program admins: the team editor

  const adminOnly = async (c: C, next: () => Promise<void>) => (isAdmin(c) ? next() : fail(c, 403, 'Only program admins (mentor PIN) can add or edit teams.'));
  app.use('/api/admin/teams', adminOnly);
  app.use('/api/admin/teams/*', adminOnly);

  /** Every team, with its settings as the editor's form. */
  app.get('/api/admin/teams', async (c) => {
    const teams = [...(await allTeams(c.env.DB, home)).values()];
    return c.json({
      ok: true,
      kits: KITS,
      teams: teams.map((t) => ({ ...summary(t), active: t.active, editable: t.id !== HOME_TEAM, form: formFromConfig(t.config) })),
    });
  });

  /** Add a team: a name and a kit; it starts with the kit's settings, to change in the editor. */
  app.post('/api/admin/teams', async (c) => {
    const b = await body(c);
    const name = typeof b?.name === 'string' ? b.name.trim() : '';
    const kit = b?.kit === 'FTC' || b?.kit === 'FLL' ? b.kit : null;
    if (!name || name.length > 40 || !kit) return fail(c, 400, 'Send a team name (up to 40 characters) and a kit: FTC or FLL.');
    const id = TeamIdSchema.safeParse(typeof b?.id === 'string' && b.id ? b.id : teamIdFrom(name));
    if (!id.success) return fail(c, 400, issues(id.error).join('; '));
    const seasonId = home.season?.id ?? seasonFor(home, new Date().toISOString().slice(0, 10)).id;
    const season = { id: seasonId, name: SEASON_NAMES[kit][seasonId] ?? ((kit === home.team.program && home.season?.name) || 'Season') };
    const raw = configFromForm(starterForm(kit, name, season));
    try {
      loadConfig(raw);
    } catch (e) {
      return fail(c, 400, e instanceof ConfigError ? e.problems.join('; ') : String(e));
    }
    const made = await c.env.DB.prepare('INSERT INTO teams (id, name, program, config) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id')
      .bind(id.data, name, kit, JSON.stringify(raw))
      .first();
    if (!made) return fail(c, 409, `There is already a team with the id "${id.data}". Pick another.`);
    forgetTeams();
    const t = (await teamById(c.env.DB, home, id.data))!;
    return c.json({ ok: true, team: { ...summary(t), active: t.active, editable: true, form: formFromConfig(t.config) } }, 201);
  });

  /** Save the editor's form. Checked with the same rules as shoptalk.config.json before anything is saved. */
  app.put('/api/admin/teams/:id', async (c) => {
    const id = c.req.param('id');
    if (id === HOME_TEAM) return fail(c, 400, "The home team's settings are in shoptalk.config.json.");
    const row = await c.env.DB.prepare('SELECT config FROM teams WHERE id = ?').bind(id).first<{ config: string | null }>();
    if (!row) return fail(c, 404, 'No such team.');
    const parsed = TeamFormSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ ok: false, errors: issues(parsed.error) }, 400);
    const raw = configFromForm(parsed.data, row.config ? JSON.parse(row.config) : null);
    try {
      loadConfig(raw);
    } catch (e) {
      return c.json({ ok: false, errors: e instanceof ConfigError ? e.problems : [String(e)] }, 400);
    }
    await c.env.DB.prepare("UPDATE teams SET name = ?, program = ?, config = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(parsed.data.name, parsed.data.kit, JSON.stringify(raw), id)
      .run();
    forgetTeams();
    const t = (await teamById(c.env.DB, home, id))!;
    return c.json({ ok: true, team: { ...summary(t), active: t.active, editable: true, form: formFromConfig(t.config) } });
  });

  /** Hide a team from the picker ({ active: false }) or show it again. Its notes and roster are kept. */
  app.patch('/api/admin/teams/:id', async (c) => {
    const id = c.req.param('id');
    const b = await body(c);
    if (typeof b?.active !== 'boolean') return fail(c, 400, 'Send { active: true } or { active: false }.');
    if (id === HOME_TEAM && !b.active) return fail(c, 400, "The home team can't be hidden.");
    const r = await c.env.DB.prepare("UPDATE teams SET active = ?, updated_at = datetime('now') WHERE id = ?").bind(b.active ? 1 : 0, id).run();
    if (!r.meta.changes) return fail(c, 404, 'No such team.');
    forgetTeams();
    return c.json({ ok: true, active: b.active });
  });

  /** A team's logo: PNG, JPEG, WebP or SVG, up to 1 MB. Shown in the app beside the ShopTalk logo. */
  app.put('/api/admin/teams/:id/logo', async (c) => {
    if (!c.env.MEDIA) return fail(c, 501, 'Logo storage needs photo storage (an R2 bucket bound as MEDIA).');
    const id = c.req.param('id');
    const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!LOGO_TYPES[type]) return fail(c, 415, 'Send a PNG, JPEG, WebP or SVG image.');
    const bytes = await c.req.arrayBuffer();
    if (bytes.byteLength > MAX_LOGO_BYTES) return fail(c, 413, 'Logo too large (max 1 MB).');
    const row = await c.env.DB.prepare('SELECT logo_key AS key FROM teams WHERE id = ?').bind(id).first<{ key: string | null }>();
    if (!row) return fail(c, 404, 'No such team.');
    // A new name for every upload: replacing a logo changes its link, so phones and the website show the new one.
    const key = `teams/${id}/logo-${Date.now()}.${LOGO_TYPES[type]}`;
    await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: type } });
    await c.env.DB.prepare("UPDATE teams SET logo_key = ?, logo_type = ?, updated_at = datetime('now') WHERE id = ?").bind(key, type, id).run();
    if (row.key && row.key !== key) await c.env.MEDIA.delete(row.key);
    forgetTeams();
    return c.json({ ok: true, logo: `/api/teams/${id}/logo?v=${encodeURIComponent(logoVersion(key)!)}` });
  });

  /** Take a team's logo off (a wrong upload): the team shows its name only until a new logo is uploaded. */
  app.delete('/api/admin/teams/:id/logo', async (c) => {
    const id = c.req.param('id');
    const row = await c.env.DB.prepare('SELECT logo_key AS key FROM teams WHERE id = ?').bind(id).first<{ key: string | null }>();
    if (!row) return fail(c, 404, 'No such team.');
    await c.env.DB.prepare("UPDATE teams SET logo_key = NULL, logo_type = NULL, updated_at = datetime('now') WHERE id = ?").bind(id).run();
    if (row.key && c.env.MEDIA) await c.env.MEDIA.delete(row.key);
    forgetTeams();
    return c.json({ ok: true, logo: null });
  });
}
