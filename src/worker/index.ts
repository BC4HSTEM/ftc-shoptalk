import { Hono, type Context } from 'hono';
import { MODEL_PROXY, upstreamFor } from '../shared/modelproxy';
import { draftMissed, draftParty, summarizerOn } from './partydraft';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import rawConfig from '../../shoptalk.config.json';
import { acronym, loadConfig } from '../shared/config/load';
import { isSessionDate, parseCapture, sessionDate } from '../shared/capture';
import { issues, NewPersonSchema, PersonPatchSchema, type RosterPerson } from '../shared/roster';
import { join, lockMentor, newPin, personPinHash, PIN_DIGITS, SESSION_COOKIE, sha256, signIn, signOut, startingPinHash, unlockMentor, whoIs, type Who } from './auth';
import { areaForAdminPath, cleanAreas } from '../shared/access';
import { d1AuthStore } from './store';
import { commitToRow, IngestSchema, robotForBranch, type CommitRow } from '../shared/commits';
import { resolveRobotId } from '../shared/robots';
import { parseMeasurement } from '../shared/measurements';
import { buildNotebook, type NotebookCapture, type NotebookEntry } from '../shared/notebook';
import { judgingCanvaCsv, judgingHtml, judgingSummary } from '../shared/rubric';
import { ListenPieceSchema } from '../shared/listen';
import { bulletCell, canvaCell, canvaCsv, canvaPages, notepadHtml, reviewedEntries } from '../shared/canva';
import { notebookCsv, notebookMarkdown } from '../shared/exports';
import { mechanismsFromProfile, ProfileIngestSchema, profileTrust } from '../shared/profiles';
import { seasonFor } from '../shared/season';
import { checkGame } from './gamewatch';
import { checkFllUpdates, forScreen, readUpdates } from './fllupdates';
import { registerQuestRoutes } from './quest';
import { makePlanner } from './questplan';
import { questBase, questBranch } from '../shared/quest';
import { registerAlumniRoutes } from './alumni';
import { registerMemberRoutes } from './members';
import { registerPointsRoutes } from './points';
import { questGithub } from './questEvents';
import { allTeams, forgetTeams, summary, teamById, type Team } from './teams';
import { HOME_TEAM } from '../shared/teams';
import { registerTeamRoutes } from './teamEditor';
import { KIT_WORDS } from '../shared/kits';
import { GithubEventSchema, SideQuestAskSchema } from '../shared/questEvents';

export interface Env {
  DB: D1Database;
  /** Optional. Photo storage needs R2, which requires a payment method on the Cloudflare account. */
  MEDIA?: R2Bucket;
  /** Optional. Workers AI, for the "workers-ai" summarizer plug-in (PARTY drafts). */
  AI?: Ai;
  /** Worker secrets, set with `npx wrangler secret put <NAME>`. Their names come from the conf(c). */
  [secret: string]: unknown;
}

// Validated once per Worker instance. A broken config fails loudly on the first request
// (and earlier: `npm run check-config` runs in CI and before every deploy).
const home = loadConfig(rawConfig);

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
/** A short video (30 s at about 2.5 Mbps is ~10 MB); phones' own camera files can be larger. */
const MAX_VIDEO_BYTES = 40 * 1024 * 1024;
const VIDEO_TYPES: Record<string, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
type MediaKind = 'photo' | 'video';
const isKind = (k: string): k is MediaKind => k === 'photo' || k === 'video';
const currentSeason = (cfg: typeof home) => seasonFor(cfg, sessionDate(new Date().toISOString(), cfg.team.timezone)).id;

const joinCodePlugin = home.plugins.auth.find((a) => a.type === 'join-code');

type Vars = { who: Who; team: Team };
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


// ---------------------------------------------------------------- every request: which device, which team

/** The team this request works on (src/worker/teams.ts), its id, and its settings. */
const team = (c: C) => c.get('team');
const tid = (c: C) => c.get('team').id;
const conf = (c: C) => c.get('team').config;

// /api/public/* is open: it serves only the notebook entries a mentor published to the team website.
// /api/game is open: it only repeats the game publisher's public document versions, and the team's
// email alert script (docs/game-watch-email.gs) reads it without a session.
// /api/teams lists team names and logos for the team picker on a new device.
const OPEN = new Set(['/api/health', '/api/config', '/api/me', '/api/join', '/api/game', '/api/teams']);

app.use('/api/*', async (c, next) => {
  const path = c.req.path;
  // The season repo's GitHub Action belongs to the home team (shoptalk.config.json).
  const ingest = path.startsWith('/api/ingest/');
  const who = ingest ? null : await whoIs(store(c), token(c));
  // A joined device works on its own team; open pages (the website) name one with ?team=, else home.
  const t = await teamById(c.env.DB, home, ingest ? HOME_TEAM : (who?.team ?? c.req.query('team') ?? HOME_TEAM));
  if (!t) return fail(c, { status: 404, error: 'No such team.' });
  c.set('team', t);
  if (who) c.set('who', who);
  // /api/alumni/* checks its own sign-in (src/worker/alumni.ts): alumni don't join the team.
  if (ingest || OPEN.has(path) || path.startsWith('/api/public/') || path.startsWith('/api/alumni/') || /^\/api\/teams\/[^/]+\/logo$/.test(path)) return next();
  if (!who) return fail(c, { status: 401, error: 'Join the team on this phone first.' });
  // Alumni and teams belong to the whole program: program admins (mentor PIN) only, not a team mentor.
  if ((path.startsWith('/api/admin/alumni') || path.startsWith('/api/admin/teams')) && !who.admin) {
    return fail(c, { status: 403, error: 'Program admins only: unlock with the mentor PIN.' });
  }
  if (path.startsWith('/api/admin/') && who.role !== 'mentor') {
    // A personal PIN opens only the areas a mentor gave that person (src/shared/access.ts).
    const area = areaForAdminPath(path);
    if (!area || !who.areas.includes(area)) return fail(c, { status: 403, error: 'Mentors only. Unlock with the mentor PIN, or your own PIN if a mentor gave you one.' });
  }
  return next();
});

// ---------------------------------------------------------------- open to everyone

/** Who this phone is. Never fails, so the app can decide whether to show the join screen. */
app.get('/api/me', async (c) => {
  const who = c.get('who') as Who | undefined;
  return c.json({
    ok: true,
    joined: Boolean(who),
    team: who ? summary(team(c)) : null,
    role: who?.role ?? null,
    admin: Boolean(who?.admin),
    mentorUntil: who?.mentorUntil ?? null,
    areas: who?.areas ?? [],
    accessUntil: who?.accessUntil ?? null,
    accessName: who?.accessName ?? null,
    person: who?.person ?? null,
  });
});

/** Join code → session cookie for this phone. */
app.post('/api/join', async (c) => {
  const body = await readJson(c);
  const label = (c.req.header('user-agent') ?? '').slice(0, 120) || null;
  // Which team this device is for. With only one team, it needn't be named.
  const active = [...(await allTeams(c.env.DB, home)).values()].filter((t) => t.active);
  const picked = typeof body?.team === 'string' ? active.find((t) => t.id === body.team) : active.length === 1 ? active[0] : undefined;
  if (!picked) return fail(c, { status: 400, error: 'Pick your team first.' });
  const r = await join(store(c), { typed: body?.code, joinCode: secret(c, joinCodePlugin?.codeSecret), ip: ip(c), label, teamId: picked.id });
  if (!r.ok) return fail(c, r);
  setCookie(c, SESSION_COOKIE, r.token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    expires: new Date(r.expiresAt),
  });
  return c.json({ ok: true, role: 'member', team: summary(picked) });
});

// ---------------------------------------------------------------- joined phones only

// ---------------------------------------------------------------- GitHub Action (its own token, no cookie)

const githubSource = home.plugins.sources.find((s) => s.type === 'github');

/** PARTY commits pushed by the season repo's GitHub Action. Re-sending the same commit is a no-op. */
/** The GitHub Action's bearer token, or a reply explaining why not. */
async function checkIngest(c: C): Promise<Response | null> {
  const expected = secret(c, githubSource?.ingestTokenSecret);
  if (!expected) return fail(c, { status: 503, error: 'Ingest is not set up (no github source or ingest token).' });
  const auth = c.req.header('authorization') ?? '';
  if (!(await sameToken(auth.replace(/^Bearer\s+/i, ''), expected))) return fail(c, { status: 401, error: 'Bad ingest token' });
  return null;
}

app.post('/api/ingest/commits', async (c) => {
  const denied = await checkIngest(c);
  if (denied) return denied;

  const parsed = IngestSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ ok: false, errors: issues(parsed.error) }, 400);
  const { repo, branch, commits } = parsed.data;
  if (githubSource && githubSource.repo.toLowerCase() !== repo.toLowerCase()) {
    return fail(c, { status: 400, error: `This ShopTalk reads commits from ${githubSource.repo}, not ${repo}.` });
  }

  const rows: CommitRow[] = [];
  const skipped: { sha: string; reason: string }[] = [];
  for (const commit of commits) {
    const r = commitToRow(commit, repo, branch, conf(c), githubSource?.branchRobots);
    if (r.ok) rows.push(r.row);
    else skipped.push({ sha: r.sha, reason: r.reason });
  }
  let stored = 0;
  if (rows.length) {
    const insert = c.env.DB.prepare(
      `INSERT OR IGNORE INTO commits
         (sha, repo, branch, robot_id, subsystem_id, area, step_id, summary, sections, author, login, committed_at, session_date, season, url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const results = await c.env.DB.batch(
      rows.map((r) => insert.bind(r.sha, r.repo, r.branch, r.robot_id, r.subsystem_id, r.area, r.step_id, r.summary, r.sections, r.author, r.login, r.committed_at, r.session_date, r.season, r.url)),
    );
    stored = results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  }
  return c.json({ ok: true, received: commits.length, stored, alreadyHad: rows.length - stored, skipped });
});

/**
 * Robot profiles from robot-profiles/<robot>.json. A robot's own main branch is trusted over copies of its
 * profile on other branches, so a stale copy on main never overwrites the robot team's version.
 */
app.post('/api/ingest/profiles', async (c) => {
  const denied = await checkIngest(c);
  if (denied) return denied;
  const parsed = ProfileIngestSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ ok: false, errors: issues(parsed.error) }, 400);
  const { branch, sha, profiles } = parsed.data;
  const today = sessionDate(new Date().toISOString(), conf(c).team.timezone);
  const result: { robotId: string; saved: boolean; reason?: string }[] = [];
  const branchRobots = githubSource?.branchRobots ?? {};
  const owner = robotForBranch(branch, conf(c), branchRobots);
  for (const { robotId: sentId, profile } of profiles) {
    const robotId = resolveRobotId(sentId, conf(c).robots) ?? sentId;
    if (!conf(c).robots.some((r) => r.id === robotId)) {
      result.push({ robotId, saved: false, reason: 'not a robot in shoptalk.config.json' });
      continue;
    }
    const have = await c.env.DB.prepare('SELECT branch FROM robot_profiles WHERE robot_id = ?').bind(robotId).first<{ branch: string }>();
    if (have && profileTrust(have.branch, robotId, robotForBranch(have.branch, conf(c), branchRobots)) > profileTrust(branch, robotId, owner)) {
      result.push({ robotId, saved: false, reason: `keeping the copy from ${have.branch}` });
      continue;
    }
    await c.env.DB.prepare(
      `INSERT INTO robot_profiles (robot_id, season, branch, sha, profile) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (robot_id) DO UPDATE SET season = excluded.season, branch = excluded.branch, sha = excluded.sha,
         profile = excluded.profile, updated_at = datetime('now')`,
    )
      .bind(robotId, seasonFor(conf(c), today).id, branch, sha ?? null, JSON.stringify(profile))
      .run();
    result.push({ robotId, saved: true });
  }
  return c.json({ ok: true, profiles: result });
});

// ShopTalk Quest Q2 (docs/quest.md): the season repo's GitHub Action reports pushes, pull requests, reviews and CI
// results on quest branches. A pull request from a task branch moves the task to review; merged, to done.
const questGh = questGithub(home.robots, home.quest.branchRoot);
const wrongRepo = (repo: string) => !!githubSource && githubSource.repo.toLowerCase() !== repo.toLowerCase();

app.post('/api/ingest/github', async (c) => {
  const denied = await checkIngest(c);
  if (denied) return denied;
  const parsed = GithubEventSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ ok: false, errors: issues(parsed.error) }, 400);
  if (wrongRepo(parsed.data.repo)) return fail(c, { status: 400, error: `This ShopTalk reads ${githubSource!.repo}, not ${parsed.data.repo}.` });
  const match = await questGh.record(c.env.DB, parsed.data);
  return c.json({ ok: true, match });
});

/** The side quest check on a pull request: may this side quest branch go into that branch yet? Reads only. */
app.post('/api/ingest/side-quest', async (c) => {
  const denied = await checkIngest(c);
  if (denied) return denied;
  const parsed = SideQuestAskSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ ok: false, errors: issues(parsed.error) }, 400);
  if (wrongRepo(parsed.data.repo)) return fail(c, { status: 400, error: `This ShopTalk reads ${githubSource!.repo}, not ${parsed.data.repo}.` });
  return c.json({ ok: true, ...(await questGh.sideQuest(c.env.DB, parsed.data.branch, parsed.data.base)) });
});

/**
 * Branches the season repo's GitHub Action should make: one quest branch per open team challenge, from its robot's
 * main. Making them is idempotent on GitHub's side, so the Action can ask on every run.
 */
app.get('/api/ingest/quest-branches', async (c) => {
  const denied = await checkIngest(c);
  if (denied) return denied;
  const { results } = await c.env.DB.prepare("SELECT robot_id AS robotId, slug, kind FROM quests WHERE team_id = 'home' AND kind = 'team' AND status = 'open' ORDER BY id").all<{
    robotId: string;
    slug: string;
    kind: 'team';
  }>();
  const branches = results.flatMap((q) => {
    const robot = conf(c).robots.find((r) => r.id === q.robotId);
    return robot ? [{ branch: questBranch(robot, q, conf(c).quest.branchRoot), base: questBase(robot, conf(c).quest.branchRoot) }] : [];
  });
  return c.json({ ok: true, repo: githubSource?.repo ?? null, branches });
});

/** Constant-time comparison for machine tokens (no case folding, unlike join codes). */
async function sameToken(a: string, b: string) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0 && a.length > 0;
}

// ShopTalk Quest: coding challenges (docs/quest.md). After the middleware, so every route needs a joined device.
// Quests need the team's code in GitHub, which only the home team has so far.
const questsHere = async (c: C, next: () => Promise<void>) =>
  tid(c) === HOME_TEAM ? next() : fail(c, { status: 404, error: 'Quests are for teams whose code is in GitHub. This team has none yet.' });
app.use('/api/quests', questsHere);
app.use('/api/quests/*', questsHere);
app.use('/api/quest-series', questsHere);
app.use('/api/admin/quests/*', questsHere);
app.use('/api/admin/quest-series', questsHere);
registerQuestRoutes(app, home.robots, home.quest.branchRoot, (c) =>
  makePlanner((c.env as Env).AI, summarizerOn(home, c.env as Env), githubSource?.repo),
);

// Team member profiles (docs/team.md): joined devices; /api/admin/members/* is mentors only.
registerMemberRoutes(app);

// Team points (docs/points.md): progress for each person, totals by robot and topic; /api/public/points has no names.
registerPointsRoutes(app, {
  steps: (c) => conf(c as C).process.steps,
  currentSeason: (c) => currentSeason(conf(c as C)),
  team: (c) => tid(c as C),
});

// Teams (docs/teams.md): the team picker, team logos, switching teams, and the team editor for program admins.
registerTeamRoutes(app, { home, store, token });

// Alumni (docs/alumni.md): /api/alumni/* passes the middleware above; /api/admin/alumni/* is mentors only.
registerAlumniRoutes(app, {
  code: (c) => secret(c, joinCodePlugin?.alumniCodeSecret),
  teamWho: (c) => whoIs(store(c), token(c)),
  store,
  ip,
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
  return r.ok ? c.json({ ok: true, role: r.mentorUntil ? 'mentor' : 'member', mentorUntil: r.mentorUntil, accessUntil: r.accessUntil }) : fail(c, r);
});
/** A student: their name (roster id) and PIN → signed in as them. The first time, with the starting PIN, also `newPin`. */
app.post('/api/signin', async (c) => {
  const body = await readJson(c);
  const r = await signIn(store(c), { token: token(c), personId: body?.personId, typed: body?.pin, newPin: body?.newPin, ip: ip(c) });
  return r.ok ? c.json(r.needNewPin ? { ok: true, needNewPin: true } : { ok: true, needNewPin: false, accessUntil: r.accessUntil }) : fail(c, r);
});
app.delete('/api/mentor', async (c) => {
  await lockMentor(store(c), token(c));
  return c.json({ ok: true, role: 'member' });
});

const ROSTER_COLS = "id, name, role, active = 1 AS active";
const toPerson = (r: Record<string, unknown>): RosterPerson => ({ id: Number(r.id), name: String(r.name), role: r.role as RosterPerson['role'], active: Boolean(r.active) });
/** Mentors also see who has a personal PIN and which areas it opens (never the PIN: only its hash is stored). */
const ADMIN_ROSTER_COLS = `${ROSTER_COLS}, pin_hash IS NOT NULL AS hasPin, areas, github_login AS githubLogin, ai_consent = 1 AS aiConsent`;
const toAdminPerson = (r: Record<string, unknown>) => ({
  ...toPerson(r),
  hasPin: Boolean(r.hasPin),
  areas: cleanAreas(r.areas),
  githubLogin: typeof r.githubLogin === 'string' ? r.githubLogin : null,
  aiConsent: Boolean(r.aiConsent),
});

/** Names to pick from on the capture screen: active people only. */
app.get('/api/roster', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT ${ROSTER_COLS} FROM roster WHERE team_id = ? AND active = 1 ORDER BY name COLLATE NOCASE`).bind(tid(c)).all();
  return c.json({ ok: true, people: results.map(toPerson) });
});

// ---------------------------------------------------------------- mentors only (/api/admin/*)

// The practice listener's pieces go to the team's Google Doc through a small Apps Script (docs/listen-to-doc.gs).
// Its address and token are Worker secrets, so a device never sees them.
const listenDoc = (env: Env) =>
  typeof env.LISTEN_DOC_URL === 'string' && env.LISTEN_DOC_URL && typeof env.LISTEN_DOC_TOKEN === 'string' && env.LISTEN_DOC_TOKEN
    ? { url: env.LISTEN_DOC_URL, token: env.LISTEN_DOC_TOKEN }
    : null;

app.get('/api/admin/listen/doc', (c) => c.json({ ok: true, on: listenDoc(c.env) !== null }));

app.post('/api/admin/listen/pieces', async (c) => {
  const doc = listenDoc(c.env);
  if (!doc) return fail(c, { status: 503, error: 'The team Google Doc is not set up (docs/listen-to-doc.gs).' });
  const parsed = ListenPieceSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ ok: false, errors: issues(parsed.error) }, 400);
  const answer = await fetch(doc.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: doc.token, ...parsed.data }) }).then(
    async (res) => (res.ok ? ((await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null) : null),
    () => null,
  );
  if (!answer?.ok) return c.json({ ok: false, error: answer?.error ? `The Google Doc script said: ${answer.error}` : 'The Google Doc did not answer. Pieces wait and are sent again.' }, 502);
  return c.json({ ok: true });
});

app.get('/api/admin/roster', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT ${ADMIN_ROSTER_COLS} FROM roster WHERE team_id = ? ORDER BY active DESC, name COLLATE NOCASE`).bind(tid(c)).all();
  return c.json({ ok: true, people: results.map(toAdminPerson) });
});

app.post('/api/admin/roster', async (c) => {
  const parsed = NewPersonSchema.safeParse(await readJson(c));
  if (!parsed.success) return c.json({ ok: false, errors: issues(parsed.error) }, 400);
  const { name, role } = parsed.data;
  const row = await c.env.DB.prepare(`INSERT INTO roster (name, role, team_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING ${ROSTER_COLS}`)
    .bind(name, role, tid(c))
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
      `UPDATE roster SET name = COALESCE(?, name), role = COALESCE(?, role), active = COALESCE(?, active), areas = COALESCE(?, areas),
              github_login = CASE WHEN ? THEN ? ELSE github_login END, ai_consent = COALESCE(?, ai_consent)
       WHERE id = ? AND team_id = ? RETURNING ${ADMIN_ROSTER_COLS}`,
    )
      .bind(
        p.name ?? null,
        p.role ?? null,
        p.active === undefined ? null : p.active ? 1 : 0,
        p.areas ? JSON.stringify(cleanAreas(p.areas)) : null,
        p.githubLogin === undefined ? 0 : 1,
        p.githubLogin || null,
        p.aiConsent === undefined ? null : p.aiConsent ? 1 : 0,
        id,
        tid(c),
      )
      .first();
    if (!row) return fail(c, { status: 404, error: 'No one with that id on the roster.' });
    return c.json({ ok: true, person: toAdminPerson(row) });
  } catch (e) {
    if (String(e).includes('github_login')) return fail(c, { status: 409, error: `GitHub username ${p.githubLogin} is already on someone else's roster entry.` });
    if (String(e).includes('UNIQUE')) return fail(c, { status: 409, error: `"${p.name}" is already on the roster.` });
    throw e;
  }
});

/** Mentors: whether the team's starting PIN is set (never the PIN: only its hash is kept). */
app.get('/api/admin/starting-pin', async (c) => {
  const row = await c.env.DB.prepare("SELECT 1 FROM team_values WHERE team_id = ? AND key = 'starting_pin_hash'").bind(tid(c)).first();
  return c.json({ ok: true, set: Boolean(row) });
});
/**
 * Mentors: set or change the starting PIN that students type the first time, before choosing their own. Students who
 * already chose theirs are not affected.
 */
app.put('/api/admin/starting-pin', async (c) => {
  const body = await readJson(c);
  const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
  if (!new RegExp(`^\\d{${PIN_DIGITS}}$`).test(pin)) return fail(c, { status: 400, error: `The starting PIN must be ${PIN_DIGITS} digits.` });
  await c.env.DB.prepare(
    "INSERT INTO team_values (team_id, key, value) VALUES (?, 'starting_pin_hash', ?) ON CONFLICT (team_id, key) DO UPDATE SET value = excluded.value",
  )
    .bind(tid(c), await startingPinHash(pin))
    .run();
  return c.json({ ok: true, set: true });
});
/**
 * Mentors: reset someone to the starting PIN (they forgot theirs, or someone else may know it). Phones signed in as
 * them are signed out right away; next time they type the starting PIN and choose a new one.
 */
app.delete('/api/admin/roster/:id/pin', async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE roster SET pin_hash = NULL WHERE id = ? AND team_id = ?').bind(id, tid(c)),
    c.env.DB.prepare('UPDATE sessions SET access_person = NULL, access_until = NULL WHERE access_person = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

/**
 * Mentors: give a mentor on this team's roster their own PIN (a new one each time; the old one stops working). It is
 * shown once. Mentors never use the starting PIN, which students know. With it they sign in as a mentor of this team.
 */
app.post('/api/admin/roster/:id/mentor-pin', async (c) => {
  const id = Number(c.req.param('id'));
  const person = await c.env.DB.prepare("SELECT id, name FROM roster WHERE id = ? AND team_id = ? AND active = 1 AND role = 'mentor'")
    .bind(id, tid(c))
    .first<{ id: number; name: string }>();
  if (!person) return fail(c, { status: 404, error: 'No active mentor with that id on this team. Make them a mentor first.' });
  const pin = newPin();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE roster SET pin_hash = ? WHERE id = ?').bind(await personPinHash(id, pin), id),
    c.env.DB.prepare('UPDATE sessions SET access_person = NULL, access_until = NULL WHERE access_person = ?').bind(id),
  ]);
  return c.json({ ok: true, name: person.name, pin });
});

/** Joined phones, so a mentor can sign out a lost or shared phone. The id is the stored hash, not the cookie. */
app.get('/api/admin/sessions', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT s.token_hash AS id, s.label, s.created_at AS createdAt, s.last_seen AS lastSeen, s.expires_at AS expiresAt,
            s.mentor_until AS mentorUntil, s.access_until AS accessUntil, r.name AS accessName
       FROM sessions s LEFT JOIN roster r ON r.id = s.access_person WHERE s.team_id = ? ORDER BY s.last_seen DESC`,
  )
    .bind(tid(c))
    .all();
  const mine = await sha256(token(c) ?? '');
  return c.json({ ok: true, sessions: results.map((r) => ({ ...r, current: r.id === mine })) });
});
app.delete('/api/admin/sessions/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ? AND team_id = ?').bind(c.req.param('id'), tid(c)).run();
  return c.json({ ok: true });
});

app.get('/api/health', (c) => c.json({ ok: true, team: conf(c).team.name, process: acronym(conf(c)) }));

/** Public, secret-free view of the team config for the phone app. */
app.get('/api/config', async (c) =>
  c.json({
    team: { ...conf(c).team, id: tid(c), logo: summary(team(c)).logo },
    process: conf(c).process,
    robots: conf(c).robots,
    subsystems: conf(c).subsystems,
    missions: conf(c).missions,
    timers: conf(c).timers,
    capture: conf(c).capture,
    quest: conf(c).quest,
    auth: conf(c).plugins.auth.map((a) => a.type),
    joinCodeSet: Boolean(secret(c, joinCodePlugin?.codeSecret)),
    transcriber: conf(c).plugins.transcriber.type,
    speechModel: conf(c).plugins.transcriber.type === 'browser-whisper' ? conf(c).plugins.transcriber.model : null,
    photoStorage: Boolean(c.env.MEDIA),
    aiDrafts: Boolean(summarizerOn(conf(c), c.env)),
    // Quests and Game Watch need GitHub and a watched game page, which only the home team has so far.
    features: { quests: tid(c) === HOME_TEAM, gameWatch: tid(c) === HOME_TEAM && Boolean(conf(c).gameWatch) },
    words: KIT_WORDS[conf(c).team.program === 'FLL' ? 'FLL' : 'FTC'],
    // FLL: FIRST's newest Challenge Updates PDF (src/worker/fllupdates.ts).
    challengeUpdates: conf(c).team.program === 'FLL' ? forScreen(await readUpdates(c.env.DB)) : null,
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
  const result = parseCapture(body, conf(c));
  if (!result.ok) return c.json({ ok: false, errors: result.errors }, 400);

  const r = result.row;
  const person = await c.env.DB.prepare('SELECT name FROM roster WHERE id = ? AND team_id = ? AND active = 1').bind(r.author_id, tid(c)).first<{ name: string }>();
  if (!person) return c.json({ ok: false, errors: ['authorId: pick a name from the roster (that person is not on it, or was removed)'] }, 400);
  const { meta } = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO captures
       (id, robot_id, subsystem_id, step_id, author, author_id, captured_at, session_date, season, track, note, has_audio, photo_count, video_count, team_id, missions)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(r.id, r.robot_id, r.subsystem_id, r.step_id, person.name, r.author_id, r.captured_at, r.session_date, r.season, r.track, r.note, r.has_audio, r.photo_count, r.video_count, tid(c), r.missions)
    .run();

  // The phone then asks for the PARTY draft (POST .../draft): a typed note now, a voice note once its words arrive.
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
    `UPDATE captures SET transcript = ?, status = CASE WHEN status = 'received' THEN 'transcribed' ELSE status END WHERE id = ? AND team_id = ?`,
  )
    .bind(text, c.req.param('id'), tid(c))
    .run();
  if (!meta.changes) return fail(c, { status: 404, error: 'Unknown capture. Send the capture first.' });
  return c.json({ ok: true });
});

/**
 * A student checks the PARTY entry: saves the five steps as they want them (edited AI draft, or written by
 * hand when there is no draft) under their roster name. From then on it is theirs; the AI never redrafts it.
 */
app.put('/api/captures/:id/party', async (c) => {
  const body = await readJson(c);
  const steps = body?.steps as Record<string, unknown> | undefined;
  const ids = conf(c).process.steps.map((s) => s.id);
  if (!steps || typeof steps !== 'object' || Object.keys(steps).some((k) => !ids.includes(k)))
    return fail(c, { status: 400, error: `Send { steps: { ${ids.join(', ')} }, checkedById }.` });
  const clean: Record<string, string> = {};
  for (const id of ids) {
    const v = steps[id] ?? '';
    if (typeof v !== 'string' || v.length > 2000) return fail(c, { status: 400, error: `${id}: text of at most 2,000 characters.` });
    clean[id] = v.trim();
  }
  if (!Object.values(clean).some(Boolean)) return fail(c, { status: 400, error: 'Write at least one step.' });
  const checkedById = Number(body?.checkedById);
  const person = Number.isInteger(checkedById)
    ? await c.env.DB.prepare('SELECT name FROM roster WHERE id = ? AND team_id = ? AND active = 1').bind(checkedById, tid(c)).first<{ name: string }>()
    : null;
  if (!person) return fail(c, { status: 400, error: 'Pick your name from the roster first.' });
  const at = new Date().toISOString();
  const { meta } = await c.env.DB.prepare(
    `UPDATE captures SET party = ?, party_flags = '[]', party_error = NULL, party_checked_by = ?, party_checked_at = ? WHERE id = ? AND team_id = ?`,
  )
    .bind(JSON.stringify(clean), person.name, at, c.req.param('id'), tid(c))
    .run();
  if (!meta.changes) return fail(c, { status: 404, error: 'Unknown capture.' });
  return c.json({ ok: true, party: { steps: clean, flags: [], checkedBy: person.name, checkedAt: at } });
});

/** The PARTY draft of a capture, for the notebook. */
async function partyOf(c: C, id: string) {
  const r = await c.env.DB.prepare('SELECT party, party_flags, party_model, party_error, party_checked_by FROM captures WHERE id = ? AND team_id = ?')
    .bind(id, tid(c))
    .first<Record<string, string | null>>();
  if (!r) return null;
  const party = r.party
    ? { steps: JSON.parse(r.party), flags: JSON.parse(r.party_flags ?? '[]'), model: r.party_model ?? '', checkedBy: r.party_checked_by }
    : null;
  return { party, error: r.party_error };
}

/**
 * Anyone signed in: draft this capture's PARTY entry now and wait for it (~10-30 s). The phone calls it after
 * sending a note's words, and the notebook's "Sort into PARTY" button calls it too. It never replaces a draft
 * or a checked entry; a note nobody asked about is drafted by the scheduled check instead.
 */
app.post('/api/captures/:id/draft', async (c) => {
  if (!summarizerOn(conf(c), c.env)) return fail(c, { status: 400, error: 'The AI summarizer is off for this team.' });
  if (!(await partyOf(c, c.req.param('id')))) return fail(c, { status: 404, error: 'Unknown capture.' });
  await draftParty(c.env, conf(c), c.req.param('id'));
  const r = await partyOf(c, c.req.param('id'));
  if (!r) return fail(c, { status: 404, error: 'Unknown capture.' });
  return c.json({ ok: !r.error, ...r });
});

/** Mentors: draft (or redraft) a capture's PARTY entry now, and wait for it. */
app.post('/api/admin/captures/:id/party', async (c) => {
  if (!summarizerOn(conf(c), c.env)) return fail(c, { status: 400, error: 'The AI summarizer is off for this team.' });
  if (!(await partyOf(c, c.req.param('id')))) return fail(c, { status: 404, error: 'Unknown capture.' });
  await draftParty(c.env, conf(c), c.req.param('id'), undefined, { force: true });
  const r = await c.env.DB.prepare('SELECT party, party_flags, party_error FROM captures WHERE id = ? AND team_id = ?').bind(c.req.param('id'), tid(c)).first<Record<string, string | null>>();
  if (!r) return fail(c, { status: 404, error: 'Unknown capture.' });
  return c.json({ ok: !r.party_error, party: r.party ? JSON.parse(r.party) : null, flags: JSON.parse(r.party_flags ?? '[]'), error: r.party_error });
});

/** Mentors: publish a capture to the team website ({ published: true }), or take it down ({ published: false }). */
app.put('/api/admin/captures/:id/publish', async (c) => {
  const body = await readJson(c);
  if (typeof body?.published !== 'boolean') return fail(c, { status: 400, error: 'Send { published: true } or { published: false }.' });
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT note, transcript, party FROM captures WHERE id = ? AND team_id = ?').bind(id, tid(c)).first<Record<string, string | null>>();
  if (!row) return fail(c, { status: 404, error: 'Unknown capture.' });
  if (body.published && !row.note && !row.transcript && !row.party) return fail(c, { status: 400, error: 'Nothing to publish yet: the note has no words.' });
  const at = body.published ? new Date().toISOString() : null;
  await c.env.DB.prepare('UPDATE captures SET published_at = ? WHERE id = ? AND team_id = ?').bind(at, id, tid(c)).run();
  return c.json({ ok: true, publishedAt: at });
});

/**
 * Upload photo or video n (0-based) of a capture. Needs the optional R2 binding MEDIA. Each item waits for a
 * mentor's approval before it can be public; sending it again replaces the file and keeps the approval.
 */
app.put('/api/captures/:id/:kind{(photos|videos)}/:n', async (c) => {
  if (!c.env.MEDIA) {
    return c.json(
      { ok: false, error: 'Photo storage is not set up on this server (no R2 bucket bound as MEDIA). Photos and videos stay on the phone.' },
      501,
    );
  }
  const id = c.req.param('id');
  const kind: MediaKind = c.req.param('kind') === 'videos' ? 'video' : 'photo';
  const n = Number(c.req.param('n'));
  const row = await c.env.DB.prepare('SELECT photo_count, video_count FROM captures WHERE id = ? AND team_id = ?').bind(id, tid(c)).first<{ photo_count: number; video_count: number }>();
  if (!row) return c.json({ ok: false, error: 'Unknown capture. Send the capture first.' }, 404);
  const count = kind === 'video' ? row.video_count : row.photo_count;
  if (!Number.isInteger(n) || n < 0 || n >= count) return c.json({ ok: false, error: `Bad ${kind} number` }, 400);

  const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
  let key: string;
  if (kind === 'photo') {
    if (!type.startsWith('image/')) return c.json({ ok: false, error: 'Send an image' }, 415);
    key = `captures/${id}/${n}.jpg`;
  } else {
    if (!VIDEO_TYPES[type]) return c.json({ ok: false, error: 'Send an MP4, WebM or QuickTime video' }, 415);
    key = `captures/${id}/v${n}.${VIDEO_TYPES[type]}`;
  }
  const max = kind === 'video' ? MAX_VIDEO_BYTES : MAX_PHOTO_BYTES;
  const declared = Number(c.req.header('content-length') ?? 0);
  if (declared > max) return c.json({ ok: false, error: `${kind === 'video' ? 'Video' : 'Photo'} too large (max ${max / 1024 / 1024} MB)` }, 413);
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength > max) return c.json({ ok: false, error: `${kind === 'video' ? 'Video' : 'Photo'} too large (max ${max / 1024 / 1024} MB)` }, 413);

  await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: type } });
  await c.env.DB.prepare(
    `INSERT INTO capture_media (capture_id, kind, n, key, content_type, bytes) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (capture_id, kind, n) DO UPDATE SET key = excluded.key, content_type = excluded.content_type, bytes = excluded.bytes`,
  )
    .bind(id, kind, n, key, type, bytes.byteLength)
    .run();
  return c.json({ ok: true, key });
});

/** A photo or video for the team (joined phones), approved or not. */
app.get('/api/media/:id/:kind/:n', async (c) => {
  const kind = c.req.param('kind');
  if (!isKind(kind)) return fail(c, { status: 404, error: 'Not found.' });
  return serveMedia(c, c.req.param('id'), kind, Number(c.req.param('n')), false);
});

/** Mentors: approve one photo or video ({ approved: true }) or hide it again ({ approved: false }). */
app.patch('/api/admin/media/:id/:kind/:n', async (c) => {
  const body = await readJson(c);
  if (typeof body?.approved !== 'boolean') return fail(c, { status: 400, error: 'Send { approved: true } or { approved: false }.' });
  const kind = c.req.param('kind');
  if (!isKind(kind)) return fail(c, { status: 404, error: 'Not found.' });
  const at = body.approved ? new Date().toISOString() : null;
  const { meta } = await c.env.DB.prepare('UPDATE capture_media SET approved_at = ?, approved_by = ? WHERE capture_id = ? AND kind = ? AND n = ? AND capture_id IN (SELECT id FROM captures WHERE team_id = ?)',
  )
    .bind(at, at ? 'mentor' : null, c.req.param('id'), kind, Number(c.req.param('n')), tid(c))
    .run();
  if (!meta.changes) return fail(c, { status: 404, error: 'No such photo or video.' });
  return c.json({ ok: true, approvedAt: at });
});

/** PARTY commits for one practice day (defaults to today in the team time zone). */
app.get('/api/commits', async (c) => {
  const date = c.req.query('date') ?? sessionDate(new Date().toISOString(), conf(c).team.timezone);
  if (!isSessionDate(date)) return c.json({ ok: false, error: 'date must be YYYY-MM-DD' }, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT sha, branch, robot_id AS robotId, subsystem_id AS subsystemId, area, step_id AS stepId, summary, sections,
            author, committed_at AS committedAt, url
       FROM commits WHERE team_id = ? AND session_date = ? ORDER BY committed_at DESC`,
  )
    .bind(tid(c), date)
    .all<Record<string, unknown> & { sections: string }>();
  return c.json({ ok: true, date, commits: results.map((r) => ({ ...r, sections: JSON.parse(r.sections) })) });
});

// ---------------------------------------------------------------- the documentation notebook

/** Seasons that have entries, newest first, with the configured season always listed. */
app.get('/api/seasons', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT season FROM captures WHERE team_id = ?1 AND season IS NOT NULL UNION SELECT season FROM commits WHERE team_id = ?1 ORDER BY season DESC`,
  )
    .bind(tid(c))
    .all<{ season: string }>();
  const ids = new Set(results.map((r) => r.season));
  const current = seasonFor(conf(c), sessionDate(new Date().toISOString(), conf(c).team.timezone));
  ids.add(current.id);
  const seasons = [...ids].sort().reverse().map((id) => (conf(c).season?.id === id ? conf(c).season : { id, name: id }));
  return c.json({ ok: true, current: current.id, seasons });
});

/**
 * Notebook days for a season (or a date range inside it): day → robot → mechanism → dev and build entries,
 * with an overview of each day. Newest day first.
 */
app.get('/api/notebook', async (c) => {
  const q = notebookQuery(c);
  if (!q) return c.json({ ok: false, error: NOTEBOOK_QUERY_ERROR }, 400);
  return c.json({ ok: true, season: q.season, days: await loadNotebook(c, q) });
});

/** The notebook as Markdown (portfolio, Google Docs, Canva) or CSV (Google Sheets), as a download. */
app.get('/api/export/:file{notebook\\.(md|csv)}', async (c) => {
  const q = notebookQuery(c);
  if (!q) return c.json({ ok: false, error: NOTEBOOK_QUERY_ERROR }, 400);
  const days = await loadNotebook(c, q);
  const format = c.req.param('file').endsWith('.md') ? 'md' : 'csv';
  const s0 = conf(c).season;
  const season = s0?.id === q.season ? s0 : { id: q.season, name: q.season };
  const body = format === 'md' ? notebookMarkdown(days, season, conf(c)) : notebookCsv(days, conf(c));
  const range = q.from === '0000-00-00' && q.to === '9999-99-99' ? '' : `-${q.from}-to-${q.to}`;
  return c.body(body, 200, {
    'content-type': format === 'md' ? 'text/markdown; charset=utf-8' : 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="notebook-${q.season}${range}.${format}"`,
    'cache-control': 'no-store',
  });
});

/**
 * Mentors: the reviewed notebook for Canva. canva.csv is a Bulk Create file (one row per notebook page);
 * notepad.html is a printable engineering notepad (one sheet per practice day) to save as PDF.
 */
app.get('/api/admin/export/:file{(canva\\.csv|notepad\\.html)}', async (c) => {
  const q = notebookQuery(c);
  if (!q) return c.json({ ok: false, error: NOTEBOOK_QUERY_ERROR }, 400);
  const pages = canvaPages(await loadEntries(c, q), conf(c));
  const s0 = conf(c).season;
  const season = s0?.id === q.season ? s0 : { id: q.season, name: q.season };
  const range = q.from === '0000-00-00' && q.to === '9999-99-99' ? '' : `-${q.from}-to-${q.to}`;
  if (c.req.param('file') === 'canva.csv') {
    return c.body(canvaCsv(pages, conf(c)), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="notebook-canva-${q.season}${range}.csv"`,
      'cache-control': 'no-store',
    });
  }
  return c.body(notepadHtml(pages, season, conf(c)), 200, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy':
      "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; base-uri 'none'; form-action 'none'",
    'cache-control': 'no-store',
  });
});

/**
 * FLL Challenge: the season's notes filed under the rubric rows (src/shared/rubric.ts), as a page to print or save as
 * PDF before the judging session. Joined devices, like the notebook.
 */
app.get('/api/export/judging.html', async (c) => {
  const q = notebookQuery(c);
  if (!q) return c.json({ ok: false, error: NOTEBOOK_QUERY_ERROR }, 400);
  const captures = (await loadEntries(c, q)).filter((e): e is NotebookCapture => e.kind === 'capture');
  const s0 = conf(c).season;
  const season = s0?.id === q.season ? s0 : { id: q.season, name: q.season };
  return c.body(judgingHtml(judgingSummary(captures, conf(c)), season, conf(c)), 200, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    'cache-control': 'no-store',
  });
});

/**
 * FLL Challenge, for Canva: the judging summary as a Bulk Create file, one row per judged area and rubric row.
 * Like canva.csv, only published notes and checked PARTY entries, and the same people may download it.
 */
app.get('/api/admin/export/judging-canva.csv', async (c) => {
  const q = notebookQuery(c);
  if (!q) return c.json({ ok: false, error: NOTEBOOK_QUERY_ERROR }, 400);
  const captures = reviewedEntries(await loadEntries(c, q)).filter((e): e is NotebookCapture => e.kind === 'capture');
  const range = q.from === '0000-00-00' && q.to === '9999-99-99' ? '' : `-${q.from}-to-${q.to}`;
  return c.body(judgingCanvaCsv(judgingSummary(captures, conf(c)), canvaCell, (xs) => bulletCell(xs)), 200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="judging-canva-${q.season}${range}.csv"`,
    'cache-control': 'no-store',
  });
});

const NOTEBOOK_QUERY_ERROR = 'season is like 2026-2027; from and to are YYYY-MM-DD';
type NotebookQuery = { season: string; from: string; to: string };

function notebookQuery(c: C): NotebookQuery | null {
  const season = c.req.query('season') ?? seasonFor(conf(c), sessionDate(new Date().toISOString(), conf(c).team.timezone)).id;
  const from = c.req.query('from') || '0000-00-00';
  const to = c.req.query('to') || '9999-99-99';
  if (!/^\d{4}-\d{4}$/.test(season) || ![from, to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) return null;
  return { season, from, to };
}

async function loadNotebook(c: C, q: NotebookQuery) {
  return buildNotebook(await loadEntries(c, q), conf(c));
}

/** Every notebook entry of a season (or a date range inside it), ungrouped. */
async function loadEntries(c: C, { season, from, to }: NotebookQuery): Promise<NotebookEntry[]> {
  const [caps, comms, meas] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, robot_id, subsystem_id, step_id, author, captured_at, track, note, transcript, has_audio, photo_count,
              video_count, party, party_flags, party_model, party_checked_by, published_at, missions
         FROM captures WHERE team_id = ? AND season = ? AND session_date BETWEEN ? AND ?`,
    )
      .bind(tid(c), season, from, to)
      .all<Record<string, string | number | null>>(),
    c.env.DB.prepare(
      `SELECT sha, robot_id, subsystem_id, area, step_id, summary, sections, author, committed_at, url
         FROM commits WHERE team_id = ? AND season = ? AND session_date BETWEEN ? AND ?`,
    )
      .bind(tid(c), season, from, to)
      .all<Record<string, string | null>>(),
    c.env.DB.prepare(
      `SELECT id, kind, robot_id, subsystem_id, element, what, value, unit, target, tolerance, method, source, step_id, note, author, measured_at
         FROM measurements WHERE team_id = ? AND season = ? AND session_date BETWEEN ? AND ?`,
    )
      .bind(tid(c), season, from, to)
      .all<Record<string, string | number | null>>(),
  ]);
  const media = await mediaFor(c, caps.results.map((r) => String(r.id)));
  const base = new URL(c.req.url).origin;
  const entries: NotebookEntry[] = [
    ...caps.results.map((r) => ({
      kind: 'capture' as const,
      id: String(r.id),
      robotId: String(r.robot_id),
      subsystemId: (r.subsystem_id as string) ?? null,
      stepId: String(r.step_id),
      author: String(r.author),
      at: String(r.captured_at),
      track: r.track === 'dev' ? ('dev' as const) : ('build' as const),
      note: (r.note as string) ?? null,
      transcript: (r.transcript as string) ?? null,
      hasAudio: Boolean(r.has_audio),
      photoCount: Number(r.photo_count ?? 0),
      videoCount: Number(r.video_count ?? 0),
      media: media.get(String(r.id)) ?? [],
      // Canva and other exports: approved photos of published notes only, never videos.
      photoUrls: r.published_at
        ? (media.get(String(r.id)) ?? []).filter((m) => m.kind === 'photo' && m.approvedAt).map((m) => `${base}/api/public/photos/${r.id}/${m.n}`)
        : [],
      publishedAt: (r.published_at as string) ?? null,
      missions: JSON.parse(String(r.missions ?? '[]')) as string[],
      party: r.party
        ? {
            steps: JSON.parse(String(r.party)) as Record<string, string>,
            flags: JSON.parse(String(r.party_flags ?? '[]')) as string[],
            model: String(r.party_model ?? ''),
            checkedBy: (r.party_checked_by as string) ?? null,
          }
        : null,
    })),
    ...comms.results.map((r) => ({
      kind: 'commit' as const,
      sha: String(r.sha),
      robotId: r.robot_id ?? null,
      subsystemId: r.subsystem_id ?? null,
      area: String(r.area),
      stepId: String(r.step_id),
      summary: String(r.summary),
      sections: JSON.parse(r.sections ?? '{}') as Record<string, string>,
      author: String(r.author),
      at: String(r.committed_at),
      url: r.url ?? null,
    })),
    ...meas.results.map((r) => ({
      kind: 'measurement' as const,
      id: String(r.id),
      measureKind: r.kind === 'field' ? ('field' as const) : ('mechanism' as const),
      robotId: (r.robot_id as string) ?? null,
      subsystemId: (r.subsystem_id as string) ?? null,
      element: (r.element as string) ?? null,
      what: String(r.what),
      value: Number(r.value),
      unit: String(r.unit),
      target: r.target === null ? null : Number(r.target),
      tolerance: r.tolerance === null ? null : Number(r.tolerance),
      method: (r.method as string) ?? null,
      source: (r.source as string) ?? null,
      stepId: (r.step_id as string) ?? null,
      note: (r.note as string) ?? null,
      author: String(r.author),
      at: String(r.measured_at),
    })),
  ];
  return entries;
}

// ---------------------------------------------------------------- measurements

/** Save a measurement. Idempotent like captures: the phone makes the id. */
app.post('/api/measurements', async (c) => {
  const result = parseMeasurement(await readJson(c), conf(c));
  if (!result.ok) return c.json({ ok: false, errors: result.errors }, 400);
  const m = result.row;
  const person = await c.env.DB.prepare('SELECT name FROM roster WHERE id = ? AND team_id = ? AND active = 1').bind(m.author_id, tid(c)).first<{ name: string }>();
  if (!person) return c.json({ ok: false, errors: ['authorId: pick a name from the roster'] }, 400);
  const { meta } = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO measurements
       (id, season, kind, robot_id, subsystem_id, element, what, value, unit, target, tolerance, method, source, step_id, note,
        author, author_id, measured_at, session_date, team_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(m.id, m.season, m.kind, m.robot_id, m.subsystem_id, m.element, m.what, m.value, m.unit, m.target, m.tolerance, m.method, m.source,
      m.step_id, m.note, person.name, m.author_id, m.measured_at, m.session_date, tid(c))
    .run();
  return c.json({ ok: true, id: m.id, created: meta.changes > 0 }, meta.changes > 0 ? 201 : 200);
});

/** A season's measurements, newest first, filtered by kind, robot or subsystem; plus field elements used so far. */
app.get('/api/measurements', async (c) => {
  const season = c.req.query('season') ?? seasonFor(conf(c), sessionDate(new Date().toISOString(), conf(c).team.timezone)).id;
  const kind = c.req.query('kind');
  const robot = c.req.query('robot');
  const sub = c.req.query('subsystem');
  const where = ['team_id = ?', 'season = ?'];
  const args: string[] = [tid(c), season];
  if (kind) (where.push('kind = ?'), args.push(kind));
  if (robot) (where.push('robot_id = ?'), args.push(robot));
  if (sub) (where.push('subsystem_id = ?'), args.push(sub));
  const [list, elements] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, kind, robot_id AS robotId, subsystem_id AS subsystemId, element, what, value, unit, target, tolerance, method, source,
              step_id AS stepId, note, author, measured_at AS measuredAt
         FROM measurements WHERE ${where.join(' AND ')} ORDER BY measured_at DESC LIMIT 500`,
    )
      .bind(...args)
      .all(),
    c.env.DB.prepare(`SELECT DISTINCT element FROM measurements WHERE team_id = ? AND season = ? AND element IS NOT NULL ORDER BY element`).bind(tid(c), season).all<{ element: string }>(),
  ]);
  return c.json({ ok: true, season, measurements: list.results, elements: elements.results.map((e) => e.element) });
});

/** Mentors can remove a wrong measurement. */
app.delete('/api/admin/measurements/:id', async (c) => {
  const { meta } = await c.env.DB.prepare('DELETE FROM measurements WHERE id = ? AND team_id = ?').bind(c.req.param('id'), tid(c)).run();
  return meta.changes ? c.json({ ok: true }) : fail(c, { status: 404, error: 'No such measurement' });
});

/** A robot's mechanisms and their details, from its Workbench profile. */
app.get('/api/robots/:id/mechanisms', async (c) => {
  const id = resolveRobotId(c.req.param('id'), conf(c).robots) ?? c.req.param('id');
  if (!conf(c).robots.some((r) => r.id === id)) return fail(c, { status: 404, error: 'Unknown robot' });
  const row = await c.env.DB.prepare('SELECT profile, branch, sha, updated_at AS updatedAt FROM robot_profiles WHERE robot_id = ?')
    .bind(id)
    .first<{ profile: string; branch: string; sha: string | null; updatedAt: string }>();
  if (!row) return c.json({ ok: true, robotId: id, source: null, mechanisms: [] });
  const profile = JSON.parse(row.profile) as Record<string, unknown>;
  return c.json({
    ok: true,
    robotId: id,
    source: { branch: row.branch, sha: row.sha, updatedAt: row.updatedAt },
    notes: typeof profile.notes === 'string' ? profile.notes : null,
    mechanisms: mechanismsFromProfile(profile, conf(c)),
  });
});

/** Captures for one practice day (defaults to today in the team time zone). */
app.get('/api/captures', async (c) => {
  const date = c.req.query('date') ?? sessionDate(new Date().toISOString(), conf(c).team.timezone);
  if (!isSessionDate(date)) return c.json({ ok: false, error: 'date must be YYYY-MM-DD' }, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT id, robot_id AS robotId, subsystem_id AS subsystemId, step_id AS stepId, author, captured_at AS capturedAt,
            note, transcript, track, has_audio AS hasAudio, photo_count AS photoCount, video_count AS videoCount, status
       FROM captures WHERE team_id = ? AND session_date = ? ORDER BY captured_at DESC`,
  )
    .bind(tid(c), date)
    .all();
  return c.json({ ok: true, date, captures: results });
});

// ---------------------------------------------------------------- public: the team website

/**
 * The notebook entries mentors published, for the team website's notebook (its sync reads this). Words a
 * student checked come first: the checked PARTY entry, else the typed note, else the transcript. Authors are
 * roster names (first names only). Photos are listed only when photo storage is on.
 */
app.get('/api/public/notebook', async (c) => {
  const season = c.req.query('season') ?? seasonFor(conf(c), sessionDate(new Date().toISOString(), conf(c).team.timezone)).id;
  if (!/^\d{4}-\d{4}$/.test(season)) return fail(c, { status: 400, error: 'season is like 2026-2027' });
  const { results } = await c.env.DB.prepare(
    `SELECT id, robot_id, subsystem_id, step_id, author, captured_at, session_date, track, note, transcript, party,
            party_checked_by, published_at, missions
       FROM captures WHERE team_id = ? AND season = ? AND published_at IS NOT NULL ORDER BY captured_at`,
  )
    .bind(tid(c), season)
    .all<Record<string, string | null>>();
  const base = new URL(c.req.url).origin;
  const media = await mediaFor(c, results.map((r) => String(r.id)));
  const entries = results.map((r) => {
    const step = conf(c).process.steps.find((s) => s.id === r.step_id);
    const robot = conf(c).robots.find((x) => x.id === r.robot_id);
    const party = r.party && r.party_checked_by ? (JSON.parse(r.party) as Record<string, string>) : null;
    const approved = (media.get(String(r.id)) ?? []).filter((m) => m.approvedAt);
    const links = (kind: MediaKind) => approved.filter((m) => m.kind === kind).map((m) => `${base}/api/public/${kind}s/${r.id}/${m.n}`);
    return {
      id: r.id,
      date: r.session_date,
      at: r.captured_at,
      robot: r.robot_id,
      robotName: robot?.name ?? r.robot_id,
      mechanism: r.subsystem_id,
      step: step?.letter ?? null,
      stepName: step?.name ?? r.step_id,
      track: r.track === 'dev' ? 'dev' : 'build',
      by: r.author,
      party: party
        ? conf(c).process.steps.filter((s) => party[s.id]).map((s) => ({ step: s.letter, name: s.name, text: party[s.id] }))
        : null,
      checkedBy: party ? r.party_checked_by : null,
      text: party ? null : (r.note ?? r.transcript ?? null),
      photos: links('photo'),
      videos: links('video'),
      // FLL: the robot-game missions the note is about, as the team named them (code and name only).
      missions: (JSON.parse(String(r.missions ?? '[]')) as string[])
        .map((id) => conf(c).missions.find((m) => m.id === id))
        .filter((m) => m !== undefined)
        .map((m) => ({ code: m.code, name: m.name })),
    };
  });
  c.header('cache-control', 'public, max-age=300');
  return c.json({ ok: true, team: conf(c).team.name, teamId: tid(c), season, entries });
});

/** An approved photo or video of a published capture. Anything else is "not found". */
app.get('/api/public/:kind{(photos|videos)}/:id/:n', (c) =>
  serveMedia(c, c.req.param('id'), c.req.param('kind') === 'videos' ? 'video' : 'photo', Number(c.req.param('n')), true),
);

/** One stored photo or video, with HTTP Range support (iPhone Safari won't play a video without it). */
async function serveMedia(c: C, id: string, kind: MediaKind, n: number, onlyPublic: boolean): Promise<Response> {
  if (!c.env.MEDIA) return fail(c, { status: 404, error: 'No photo storage.' });
  const row = await c.env.DB.prepare(
    `SELECT m.key, m.content_type AS type FROM capture_media m JOIN captures c ON c.id = m.capture_id
      WHERE m.capture_id = ? AND m.kind = ? AND m.n = ?
        AND (c.team_id = ? OR ?)
        ${onlyPublic ? 'AND m.approved_at IS NOT NULL AND c.published_at IS NOT NULL' : ''}`,
  )
    // A published, approved photo is public whichever team it is from; anything else stays inside its team.
    .bind(id, kind, Number.isInteger(n) ? n : -1, tid(c), onlyPublic ? 1 : 0)
    .first<{ key: string; type: string }>();
  if (!row) return fail(c, { status: 404, error: 'Not found.' });
  const cache = onlyPublic ? 'public, max-age=86400' : 'private, max-age=3600';
  const range = parseRange(c.req.header('range'));
  if (range === 'bad') return new Response(null, { status: 416 });
  let obj: R2ObjectBody | null;
  try {
    obj = await c.env.MEDIA.get(row.key, range ? { range } : undefined);
  } catch {
    const head = await c.env.MEDIA.head(row.key);
    return new Response(null, { status: head ? 416 : 404, headers: head ? { 'content-range': `bytes */${head.size}` } : {} });
  }
  if (!obj) return fail(c, { status: 404, error: 'Not found.' });
  const headers: Record<string, string> = {
    'content-type': obj.httpMetadata?.contentType ?? row.type,
    'cache-control': cache,
    'accept-ranges': 'bytes',
  };
  if (!range) return new Response(obj.body, { headers: { ...headers, 'content-length': String(obj.size) } });
  const total = obj.size;
  const start = 'suffix' in range ? Math.max(0, total - range.suffix) : (range.offset ?? 0);
  const end = 'length' in range && range.length !== undefined ? Math.min(total - 1, start + range.length - 1) : total - 1;
  if (start >= total) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${total}` } });
  return new Response(obj.body, {
    status: 206,
    headers: { ...headers, 'content-range': `bytes ${start}-${end}/${total}`, 'content-length': String(end - start + 1) },
  });
}

/** One "bytes=a-b", "bytes=a-" or "bytes=-n" range. Several ranges are answered with the whole file. */
export function parseRange(h: string | undefined): R2Range | null | 'bad' {
  if (!h) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(h.trim());
  if (!m) return h.includes(',') ? null : 'bad';
  const [a, b] = [m[1], m[2]];
  if (!a && !b) return 'bad';
  if (!a) return Number(b) > 0 ? { suffix: Number(b) } : 'bad';
  const offset = Number(a);
  if (!b) return { offset };
  if (Number(b) < offset) return 'bad';
  return { offset, length: Number(b) - offset + 1 };
}

export type MediaItem = { kind: MediaKind; n: number; approvedAt: string | null };

/** The stored photos and videos of some captures, in order. Empty without photo storage. */
async function mediaFor(c: C, ids: string[]): Promise<Map<string, MediaItem[]>> {
  const out = new Map<string, MediaItem[]>();
  if (!c.env.MEDIA || !ids.length) return out;
  // D1 allows 100 bound values per statement.
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await c.env.DB.prepare(
      `SELECT capture_id AS id, kind, n, approved_at AS approvedAt FROM capture_media
        WHERE capture_id IN (${chunk.map(() => '?').join(',')}) ORDER BY capture_id, kind, n`,
    )
      .bind(...chunk)
      .all<{ id: string; kind: MediaKind; n: number; approvedAt: string | null }>();
    for (const r of results) out.set(r.id, [...(out.get(r.id) ?? []), { kind: r.kind, n: r.n, approvedAt: r.approvedAt }]);
  }
  return out;
}

// ---------------------------------------------------------------- Game Watch

/**
 * What changed in the game manual and team updates (newest first), the documents being watched, and the
 * last check. `since` (an ISO time) limits changes to ones found after it, for the app's banner.
 */
/**
 * Speech-model files, passed through from Hugging Face and jsDelivr (allow-list in shared/modelproxy.ts), so
 * phones only talk to ShopTalk. Joined phones only. Cloudflare's cache keeps a copy near the team.
 */
app.on(['GET', 'HEAD'], `${MODEL_PROXY}*`, async (c) => {
  const upstream = upstreamFor(c.req.path.slice(MODEL_PROXY.length));
  if (!upstream) return fail(c, { status: 404, error: 'Not a speech-model file.' });
  const headers = new Headers();
  const range = c.req.header('range');
  if (range) headers.set('range', range);
  const r = await fetch(upstream, { method: c.req.method, headers, redirect: 'follow', cf: { cacheEverything: true, cacheTtl: 7 * 86400 } });
  const out = new Headers();
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
    const v = r.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set('cache-control', 'private, max-age=604800');
  return new Response(c.req.method === 'HEAD' ? null : r.body, { status: r.status, headers: out });
});

app.get('/api/game', async (c) => {
  if (!conf(c).gameWatch || tid(c) !== HOME_TEAM) return c.json({ ok: true, watching: null, state: null, changes: [], documents: [] });
  const since = c.req.query('since') ?? '';
  const [changes, docs, state] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, path, url, title, grp AS "group", kind, old_version AS oldVersion, new_version AS newVersion, updated, found_at AS foundAt
         FROM game_changes WHERE found_at > ? ORDER BY found_at DESC, id DESC LIMIT 50`,
    )
      .bind(since)
      .all(),
    c.env.DB.prepare(`SELECT path, url, title, grp AS "group", version, updated FROM game_items ORDER BY grp, path`).all(),
    c.env.DB.prepare(`SELECT checked_at AS checkedAt, ok, error, item_count AS itemCount FROM game_watch_state WHERE id = 1`).first(),
  ]);
  return c.json({
    ok: true,
    watching: conf(c).gameWatch?.url ?? null,
    state: state ? { ...state, ok: Boolean(state.ok) } : null,
    changes: changes.results,
    documents: docs.results,
  });
});

/** Check the game page now instead of waiting for the hourly check. */
app.post('/api/admin/game/check', async (c) => c.json(await checkGame(c.env, home)));

/** Check FIRST's FLL Challenge Updates now instead of waiting for the hourly check. */
app.post('/api/admin/fll-updates/check', async (c) => c.json(await checkFllUpdates(c.env)));

export default {
  fetch: app.fetch,
  // Every 10 minutes: drafts for notes that missed theirs. On the hour: Game Watch, and FLL Challenge Updates when there's an FLL team.
  // Awaited, not waitUntil: a scheduled run may take minutes, waitUntil work is cut off after ~30 s.
  async scheduled(event: ScheduledController, env: Env) {
    const teams = [...(await allTeams(env.DB, home)).values()].filter((t) => t.active);
    const jobs: Promise<unknown>[] = teams.map((t) => draftMissed(env, t.config, t.id));
    if (new Date(event.scheduledTime).getUTCMinutes() < 10) {
      jobs.push(checkGame(env, home));
      if (teams.some((t) => t.config.team.program === 'FLL')) jobs.push(checkFllUpdates(env));
    }
    await Promise.allSettled(jobs);
  },
} satisfies ExportedHandler<Env>;
