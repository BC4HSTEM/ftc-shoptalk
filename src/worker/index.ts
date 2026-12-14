import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import rawConfig from '../../shoptalk.config.json';
import { acronym, loadConfig } from '../shared/config/load';
import { isSessionDate, parseCapture, sessionDate } from '../shared/capture';
import { issues, NewPersonSchema, PersonPatchSchema, type RosterPerson } from '../shared/roster';
import { join, lockMentor, SESSION_COOKIE, sha256, signOut, unlockMentor, whoIs, type Who } from './auth';
import { d1AuthStore } from './store';
import { commitToRow, IngestSchema, type CommitRow } from '../shared/commits';

export interface Env {
  DB: D1Database;
  /** Optional. Photo storage needs R2, which requires a payment method on the Cloudflare account. */
  MEDIA?: R2Bucket;
  /** Worker secrets, set with `npx wrangler secret put <NAME>`. Their names come from the config. */
  [secret: string]: unknown;
}

// Validated once per Worker instance. A broken config fails loudly on the first request
// (and earlier: `npm run check-config` runs in CI and before every deploy).
const config = loadConfig(rawConfig);

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const joinCodePlugin = config.plugins.auth.find((a) => a.type === 'join-code');

type Vars = { who: Who };
type C = Context<{ Bindings: Env; Variables: Vars }>;

export const app = new Hono<{ Bindings: Env; Variables: Vars }>();

const secret = (c: C, name: string | undefined) => (name && typeof c.env[name] === 'string' ? (c.env[name] as string) : undefined);
const ip = (c: C) => c.req.header('cf-connecting-ip') ?? 'unknown';
const token = (c: C) => getCookie(c, SESSION_COOKIE);
const store = (c: C) => d1AuthStore(c.env.DB);
const fail = (c: C, r: { status: 400 | 401 | 403 | 404 | 409 | 429 | 503; error: string }) => c.json({ ok: false, error: r.error }, r.status);

async function readJson(c: C): Promise<Record<string, unknown> | null> {
  try {
    const b = await c.req.json();
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- open to everyone

/** Who this phone is. Never fails, so the app can decide whether to show the join screen. */
app.get('/api/me', async (c) => {
  const who = await whoIs(store(c), token(c));
  return c.json({ ok: true, joined: Boolean(who), role: who?.role ?? null, mentorUntil: who?.mentorUntil ?? null });
});

/** Join code → session cookie for this phone. */
app.post('/api/join', async (c) => {
  const body = await readJson(c);
  const label = (c.req.header('user-agent') ?? '').slice(0, 120) || null;
  const r = await join(store(c), { typed: body?.code, joinCode: secret(c, joinCodePlugin?.codeSecret), ip: ip(c), label });
  if (!r.ok) return fail(c, r);
  setCookie(c, SESSION_COOKIE, r.token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    expires: new Date(r.expiresAt),
  });
  return c.json({ ok: true, role: 'member' });
});

// ---------------------------------------------------------------- joined phones only

// ---------------------------------------------------------------- GitHub Action (its own token, no cookie)

const githubSource = config.plugins.sources.find((s) => s.type === 'github');

/** PARTY commits pushed by the season repo's GitHub Action. Re-sending the same commit is a no-op. */
app.post('/api/ingest/commits', async (c) => {
  const expected = secret(c, githubSource?.ingestTokenSecret);
  if (!expected) return fail(c, { status: 503, error: 'Commit ingest is not set up (no github source or ingest token).' });
  const auth = c.req.header('authorization') ?? '';
  if (!(await sameToken(auth.replace(/^Bearer\s+/i, ''), expected))) return fail(c, { status: 401, error: 'Bad ingest token' });

  const parsed = IngestSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ ok: false, errors: issues(parsed.error) }, 400);
  const { repo, branch, commits } = parsed.data;
  if (githubSource && githubSource.repo.toLowerCase() !== repo.toLowerCase()) {
    return fail(c, { status: 400, error: `This ShopTalk reads commits from ${githubSource.repo}, not ${repo}.` });
  }

  const rows: CommitRow[] = [];
  const skipped: { sha: string; reason: string }[] = [];
  for (const commit of commits) {
    const r = commitToRow(commit, repo, branch, config, githubSource?.branchRobots);
    if (r.ok) rows.push(r.row);
    else skipped.push({ sha: r.sha, reason: r.reason });
  }
  let stored = 0;
  if (rows.length) {
    const insert = c.env.DB.prepare(
      `INSERT OR IGNORE INTO commits
         (sha, repo, branch, robot_id, subsystem_id, area, step_id, summary, sections, author, committed_at, session_date, season, url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const results = await c.env.DB.batch(
      rows.map((r) => insert.bind(r.sha, r.repo, r.branch, r.robot_id, r.subsystem_id, r.area, r.step_id, r.summary, r.sections, r.author, r.committed_at, r.session_date, r.season, r.url)),
    );
    stored = results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  }
  return c.json({ ok: true, received: commits.length, stored, alreadyHad: rows.length - stored, skipped });
});

/** Constant-time comparison for machine tokens (no case folding, unlike join codes). */
async function sameToken(a: string, b: string) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0 && a.length > 0;
}

const OPEN = new Set(['/api/health', '/api/config', '/api/me', '/api/join', '/api/ingest/commits']);

app.use('/api/*', async (c, next) => {
  if (OPEN.has(c.req.path)) return next();
  const who = await whoIs(store(c), token(c));
  if (!who) return fail(c, { status: 401, error: 'Join the team on this phone first.' });
  c.set('who', who);
  if (c.req.path.startsWith('/api/admin/') && who.role !== 'mentor') {
    return fail(c, { status: 403, error: 'Mentors only. Unlock with the mentor PIN.' });
  }
  return next();
});

app.post('/api/signout', async (c) => {
  await signOut(store(c), token(c));
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
  return c.json({ ok: true });
});

/** Mentor PIN → mentor mode on this phone for 12 hours. DELETE ends it early. */
app.post('/api/mentor', async (c) => {
  const body = await readJson(c);
  const r = await unlockMentor(store(c), { token: token(c), typed: body?.pin, mentorPin: secret(c, joinCodePlugin?.mentorPinSecret), ip: ip(c) });
  return r.ok ? c.json({ ok: true, role: 'mentor', mentorUntil: r.mentorUntil }) : fail(c, r);
});
app.delete('/api/mentor', async (c) => {
  await lockMentor(store(c), token(c));
  return c.json({ ok: true, role: 'member' });
});

const ROSTER_COLS = "id, name, role, active = 1 AS active";
const toPerson = (r: Record<string, unknown>): RosterPerson => ({ id: Number(r.id), name: String(r.name), role: r.role as RosterPerson['role'], active: Boolean(r.active) });

/** Names to pick from on the capture screen: active people only. */
app.get('/api/roster', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT ${ROSTER_COLS} FROM roster WHERE active = 1 ORDER BY name COLLATE NOCASE`).all();
  return c.json({ ok: true, people: results.map(toPerson) });
});

// ---------------------------------------------------------------- mentors only (/api/admin/*)

app.get('/api/admin/roster', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT ${ROSTER_COLS} FROM roster ORDER BY active DESC, name COLLATE NOCASE`).all();
  return c.json({ ok: true, people: results.map(toPerson) });
});

app.post('/api/admin/roster', async (c) => {
  const parsed = NewPersonSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ ok: false, errors: issues(parsed.error) }, 400);
  const { name, role } = parsed.data;
  const row = await c.env.DB.prepare(`INSERT INTO roster (name, role) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING ${ROSTER_COLS}`)
    .bind(name, role)
    .first();
  if (!row) return fail(c, { status: 409, error: `"${name}" is already on the roster. Add a nickname or initial to tell them apart.` });
  return c.json({ ok: true, person: toPerson(row) }, 201);
});

app.patch('/api/admin/roster/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const parsed = PersonPatchSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ ok: false, errors: issues(parsed.error) }, 400);
  const p = parsed.data;
  try {
    const row = await c.env.DB.prepare(
      `UPDATE roster SET name = COALESCE(?, name), role = COALESCE(?, role), active = COALESCE(?, active) WHERE id = ? RETURNING ${ROSTER_COLS}`,
    )
      .bind(p.name ?? null, p.role ?? null, p.active === undefined ? null : p.active ? 1 : 0, id)
      .first();
    if (!row) return fail(c, { status: 404, error: 'No one with that id on the roster.' });
    return c.json({ ok: true, person: toPerson(row) });
  } catch (e) {
    if (String(e).includes('UNIQUE')) return fail(c, { status: 409, error: `"${p.name}" is already on the roster.` });
    throw e;
  }
});

/** Joined phones, so a mentor can sign out a lost or shared phone. The id is the stored hash, not the cookie. */
app.get('/api/admin/sessions', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT token_hash AS id, label, created_at AS createdAt, last_seen AS lastSeen, expires_at AS expiresAt, mentor_until AS mentorUntil
       FROM sessions ORDER BY last_seen DESC`,
  ).all();
  const mine = await sha256(token(c) ?? '');
  return c.json({ ok: true, sessions: results.map((r) => ({ ...r, current: r.id === mine })) });
});
app.delete('/api/admin/sessions/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

app.get('/api/health', (c) => c.json({ ok: true, team: config.team.name, process: acronym(config) }));

/** Public, secret-free view of the team config for the phone app. */
app.get('/api/config', (c) =>
  c.json({
    team: config.team,
    process: config.process,
    robots: config.robots,
    subsystems: config.subsystems,
    timers: config.timers,
    capture: config.capture,
    auth: config.plugins.auth.map((a) => a.type),
    joinCodeSet: Boolean(secret(c, joinCodePlugin?.codeSecret)),
    transcriber: config.plugins.transcriber.type,
    speechModel: config.plugins.transcriber.type === 'browser-whisper' ? config.plugins.transcriber.model : null,
    photoStorage: Boolean(c.env.MEDIA),
  }),
);

/** Save a capture. Idempotent: sending the same id again is a no-op that still returns 200. */
app.post('/api/captures', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, errors: ['Body must be JSON'] }, 400);
  }
  const result = parseCapture(body, config);
  if (!result.ok) return c.json({ ok: false, errors: result.errors }, 400);

  const r = result.row;
  const person = await c.env.DB.prepare('SELECT name FROM roster WHERE id = ? AND active = 1').bind(r.author_id).first<{ name: string }>();
  if (!person) return c.json({ ok: false, errors: ['authorId: pick a name from the roster (that person is not on it, or was removed)'] }, 400);
  const { meta } = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO captures
       (id, robot_id, subsystem_id, step_id, author, author_id, captured_at, session_date, season, track, note, has_audio, photo_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(r.id, r.robot_id, r.subsystem_id, r.step_id, person.name, r.author_id, r.captured_at, r.session_date, r.season, r.track, r.note, r.has_audio, r.photo_count)
    .run();

  return c.json({ ok: true, id: r.id, created: meta.changes > 0, sessionDate: r.session_date, photoStorage: Boolean(c.env.MEDIA) });
});

/**
 * The words of a capture's voice note, transcribed on the phone (audio never leaves it).
 * Sending again replaces the text, so a retry after a dropped connection is harmless.
 */
app.put('/api/captures/:id/transcript', async (c) => {
  const body = await readJson(c);
  const text = typeof body?.text === 'string' ? body.text.trim() : null;
  if (text === null || text.length > 10_000) return fail(c, { status: 400, error: 'Send { "text": "..." } (at most 10,000 characters).' });
  const { meta } = await c.env.DB.prepare(
    `UPDATE captures SET transcript = ?, status = CASE WHEN status = 'received' THEN 'transcribed' ELSE status END WHERE id = ?`,
  )
    .bind(text, c.req.param('id'))
    .run();
  if (!meta.changes) return fail(c, { status: 404, error: 'Unknown capture. Send the capture first.' });
  return c.json({ ok: true });
});

/** Upload photo n (0-based) of a capture. Needs the optional R2 binding MEDIA. */
app.put('/api/captures/:id/photos/:n', async (c) => {
  if (!c.env.MEDIA) {
    return c.json(
      { ok: false, error: 'Photo storage is not set up on this server (no R2 bucket bound as MEDIA). Photos stay on the phone.' },
      501,
    );
  }
  const id = c.req.param('id');
  const n = Number(c.req.param('n'));
  const row = await c.env.DB.prepare('SELECT photo_count FROM captures WHERE id = ?').bind(id).first<{ photo_count: number }>();
  if (!row) return c.json({ ok: false, error: 'Unknown capture. Send the capture first.' }, 404);
  if (!Number.isInteger(n) || n < 0 || n >= row.photo_count) return c.json({ ok: false, error: 'Bad photo number' }, 400);

  const type = c.req.header('content-type') ?? '';
  if (!type.startsWith('image/')) return c.json({ ok: false, error: 'Send an image' }, 415);
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength > MAX_PHOTO_BYTES) return c.json({ ok: false, error: 'Photo too large (max 5 MB)' }, 413);

  const key = `captures/${id}/${n}.jpg`;
  await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: type } });
  // Record the key once, even if the upload is retried.
  await c.env.DB.prepare(`UPDATE captures SET media = json_insert(media, '$[#]', ?) WHERE id = ? AND instr(media, ?) = 0`)
    .bind(key, id, `"${key}"`)
    .run();
  return c.json({ ok: true, key });
});

/** PARTY commits for one practice day (defaults to today in the team time zone). */
app.get('/api/commits', async (c) => {
  const date = c.req.query('date') ?? sessionDate(new Date().toISOString(), config.team.timezone);
  if (!isSessionDate(date)) return c.json({ ok: false, error: 'date must be YYYY-MM-DD' }, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT sha, branch, robot_id AS robotId, subsystem_id AS subsystemId, area, step_id AS stepId, summary, sections,
            author, committed_at AS committedAt, url
       FROM commits WHERE session_date = ? ORDER BY committed_at DESC`,
  )
    .bind(date)
    .all<Record<string, unknown> & { sections: string }>();
  return c.json({ ok: true, date, commits: results.map((r) => ({ ...r, sections: JSON.parse(r.sections) })) });
});

/** Captures for one practice day (defaults to today in the team time zone). */
app.get('/api/captures', async (c) => {
  const date = c.req.query('date') ?? sessionDate(new Date().toISOString(), config.team.timezone);
  if (!isSessionDate(date)) return c.json({ ok: false, error: 'date must be YYYY-MM-DD' }, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT id, robot_id AS robotId, subsystem_id AS subsystemId, step_id AS stepId, author, captured_at AS capturedAt,
            note, transcript, track, has_audio AS hasAudio, photo_count AS photoCount, media, status
       FROM captures WHERE session_date = ? ORDER BY captured_at DESC`,
  )
    .bind(date)
    .all();
  return c.json({ ok: true, date, captures: results });
});

export default {
  fetch: app.fetch,
  // Nightly session digest (milestone 6).
  async scheduled(_event: ScheduledController, _env: Env, _ctx: ExecutionContext) {},
} satisfies ExportedHandler<Env>;
