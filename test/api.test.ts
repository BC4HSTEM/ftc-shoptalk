/**
 * The Worker's routes against a real (local, in-memory) D1 database from wrangler, with all migrations applied.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { app, type Env } from '../src/worker/index';
import { checkGame } from '../src/worker/gamewatch';
import { checkFllUpdates } from '../src/worker/fllupdates';
import { draftMissed, draftParty, summarizerOn } from '../src/worker/partydraft';
import { loadConfig } from '../src/shared/config/load';
import teamConfig from '../shoptalk.config.json';

const JOIN = 'Carrot-Hive-42';
const PIN = '7319';
const INGEST = 'test-ingest-token-0123456789';
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  env = { ...proxy.env, JOIN_CODE: JOIN, MENTOR_PIN: PIN, INGEST_TOKEN: INGEST };
  for (const f of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${f}`, 'utf8').replace(/--.*$/gm, '');
    const statements = sql.split(';').map((s) => s.trim()).filter(Boolean);
    await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
  }
}, 30_000);
afterAll(() => proxy?.dispose());

/** A tiny client that keeps the session cookie, like a phone's browser. */
function phone(ip = '10.0.0.1') {
  let cookie = '';
  return async (path: string, init: { method?: string; body?: unknown; raw?: Uint8Array; headers?: Record<string, string> } = {}) => {
    const res = await app.request(
      path,
      {
        method: init.method ?? (init.body === undefined && init.raw === undefined ? 'GET' : 'POST'),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}), ...init.headers },
        body: (init.raw as BodyInit | undefined) ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
      },
      env,
    );
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') ?? '';
    if (/^(image|video)\//.test(type)) return { status: res.status, body: new Uint8Array(await res.arrayBuffer()) as unknown as Record<string, any>, setCookie: set, headers: res.headers };
    const json = type.includes('json');
    return { status: res.status, body: (json ? await res.json() : await res.text()) as Record<string, any>, setCookie: set, headers: res.headers };
  };
}

async function mentorPhone() {
  const p = phone('10.0.0.9');
  await p('/api/join', { body: { code: JOIN, team: 'home' } });
  await p('/api/mentor', { body: { pin: PIN } });
  return p;
}

const capture = (authorId: number) => ({
  id: crypto.randomUUID(),
  robotId: 'green',
  subsystemId: 'intake',
  stepId: 'rapid-prototype',
  authorId,
  capturedAt: '2026-12-13T21:15:00.000Z',
  note: 'Widened the roller gap to 4 cm',
  hasAudio: false,
  photoCount: 0,
});

describe('before joining', () => {
  it('health, config and me are open', async () => {
    const p = phone();
    expect((await p('/api/health')).status).toBe(200);
    expect((await p('/api/config')).body.joinCodeSet).toBe(true);
    expect((await p('/api/me')).body).toMatchObject({ joined: false, role: null });
  });
  it('everything else says to join first', async () => {
    const p = phone();
    for (const path of ['/api/captures', '/api/roster', '/api/admin/roster']) {
      expect((await p(path)).status, path).toBe(401);
    }
    expect((await p('/api/captures', { body: capture(1) })).status).toBe(401);
  });
});

describe('joining', () => {
  it('a wrong code is refused and sets no cookie', async () => {
    const r = await phone()('/api/join', { body: { code: 'nope' } });
    expect(r.status).toBe(401);
    expect(r.setCookie).toBeNull();
  });
  it('the right code sets a secure, script-proof cookie', async () => {
    const p = phone();
    const r = await p('/api/join', { body: { code: ' carrot-hive-42 ' } });
    expect(r.status).toBe(200);
    expect(r.setCookie).toMatch(/^st_session=[\w-]{43};/);
    expect(r.setCookie).toMatch(/HttpOnly/);
    expect(r.setCookie).toMatch(/Secure/);
    expect(r.setCookie).toMatch(/SameSite=Lax/);
    expect((await p('/api/me')).body).toMatchObject({ joined: true, role: 'member' });
    expect((await p('/api/roster')).status).toBe(200);
  });
  it('locks out an IP address after 10 wrong codes', async () => {
    const p = phone('10.6.6.6');
    for (let i = 0; i < 9; i++) expect((await p('/api/join', { body: { code: `x${i}` } })).status).toBe(401);
    expect((await p('/api/join', { body: { code: 'x9' } })).status).toBe(429);
    expect((await p('/api/join', { body: { code: JOIN } })).status).toBe(429);
  });
});

describe('mentors', () => {
  it('a member cannot open admin pages until the PIN is typed', async () => {
    const p = phone();
    await p('/api/join', { body: { code: JOIN } });
    expect((await p('/api/admin/roster')).status).toBe(403);
    expect((await p('/api/mentor', { body: { pin: '0000' } })).status).toBe(401);
    expect((await p('/api/mentor', { body: { pin: PIN } })).body).toMatchObject({ ok: true, role: 'mentor' });
    expect((await p('/api/admin/roster')).status).toBe(200);
    await p('/api/mentor', { method: 'DELETE' });
    expect((await p('/api/admin/roster')).status).toBe(403);
  });

  it('manage the roster: add, refuse duplicates and bad names, rename, hide', async () => {
    const m = await mentorPhone();
    const add = await m('/api/admin/roster', { body: { name: 'Maya' } });
    expect(add.status).toBe(201);
    expect(add.body.person).toMatchObject({ name: 'Maya', role: 'student', active: true });
    expect((await m('/api/admin/roster', { body: { name: 'maya' } })).status).toBe(409);
    expect((await m('/api/admin/roster', { body: { name: 'maya@school.org' } })).status).toBe(400);
    expect((await m('/api/admin/roster', { body: { name: 'Coach Alex', role: 'mentor' } })).body.person.role).toBe('mentor');

    const id = add.body.person.id;
    expect((await m(`/api/admin/roster/${id}`, { method: 'PATCH', body: { name: 'Maya R' } })).body.person.name).toBe('Maya R');
    expect((await m(`/api/admin/roster/${id}`, { method: 'PATCH', body: { active: false } })).body.person.active).toBe(false);
    const names = (await m('/api/roster')).body.people.map((p: { name: string }) => p.name);
    expect(names).not.toContain('Maya R');
    expect(names).toContain('Coach Alex');
  });

  it('can see joined phones and sign one out', async () => {
    const m = await mentorPhone();
    const lost = phone('10.0.0.50');
    await lost('/api/join', { body: { code: JOIN } });
    const { sessions } = (await m('/api/admin/sessions')).body;
    expect(sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    for (const s of sessions.filter((s: { current: boolean }) => !s.current)) {
      expect((await m(`/api/admin/sessions/${s.id}`, { method: 'DELETE' })).status).toBe(200);
    }
    expect((await lost('/api/me')).body.joined).toBe(false);
    expect((await m('/api/me')).body.role).toBe('mentor');
  });
});

describe('captures', () => {
  it('need an active roster name, and store the name from the roster', async () => {
    const m = await mentorPhone();
    const sam = (await m('/api/admin/roster', { body: { name: 'Sam' } })).body.person;
    const p = phone();
    await p('/api/join', { body: { code: JOIN } });

    expect((await p('/api/captures', { body: capture(99999) })).status).toBe(400);
    const c = capture(sam.id);
    const saved = await p('/api/captures', { body: c });
    expect(saved.body).toMatchObject({ ok: true, created: true });

    const today = (await p('/api/captures?date=2026-12-13')).body.captures;
    expect(today.find((x: { id: string }) => x.id === c.id)?.author).toBe('Sam');

    // The phone sends the transcript after transcribing on the device.
    const t = await p(`/api/captures/${c.id}/transcript`, { method: 'PUT', body: { text: ' Widened the gap. ' } });
    expect(t.status).toBe(200);
    expect((await p('/api/captures?date=2026-12-13')).body.captures.find((x: { id: string }) => x.id === c.id)).toMatchObject({ transcript: 'Widened the gap.', status: 'transcribed' });
    expect((await p('/api/captures/nope/transcript', { method: 'PUT', body: { text: 'x' } })).status).toBe(404);
    expect((await p(`/api/captures/${c.id}/transcript`, { method: 'PUT', body: { text: 'x'.repeat(10_001) } })).status).toBe(400);

    // Hidden people can no longer be picked.
    await m(`/api/admin/roster/${sam.id}`, { method: 'PATCH', body: { active: false } });
    expect((await p('/api/captures', { body: capture(sam.id) })).status).toBe(400);
  });
});

describe('sign out', () => {
  it('ends the session', async () => {
    const p = phone();
    await p('/api/join', { body: { code: JOIN } });
    await p('/api/signout', { method: 'POST' });
    expect((await p('/api/roster')).status).toBe(401);
  });
});

describe('commit ingest (GitHub Action)', () => {
  const push = (token: string, body: unknown) =>
    app.request(
      '/api/ingest/commits',
      { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) },
      env,
    );
  const body = {
    repo: 'BC4HSTEM/bc4hstem-2026-2027-biobuzz',
    branch: 'bots/mentors/main',
    commits: [
      { sha: 'aaaaaaa1', message: 'R(leds): show the alliance color\n\nDid: called showAlliance', author: 'Alex', timestamp: '2026-12-13T20:00:00Z', url: 'https://github.com/x/y/commit/aaaaaaa1' },
      { sha: 'aaaaaaa2', message: "Merge branch 'main'", author: 'Alex', timestamp: '2026-12-13T20:01:00Z' },
      { sha: 'aaaaaaa3', message: 'wip', author: 'Alex', timestamp: '2026-12-13T20:02:00Z' },
    ],
  };

  it('needs the ingest token, not a cookie', async () => {
    expect((await push('wrong', body)).status).toBe(401);
  });
  it('refuses other repos', async () => {
    expect((await push(INGEST, { ...body, repo: 'someone/else' })).status).toBe(400);
  });
  it('stores PARTY commits once and says why others were skipped', async () => {
    const first = (await (await push(INGEST, body)).json()) as Record<string, any>;
    expect(first).toMatchObject({ ok: true, received: 3, stored: 1, alreadyHad: 0 });
    expect(first.skipped.map((s: { reason: string }) => s.reason)).toEqual(['merge, revert or fixup', 'not a PARTY commit']);
    const again = (await (await push(INGEST, body)).json()) as Record<string, any>;
    expect(again).toMatchObject({ stored: 0, alreadyHad: 1 });

    const p = phone();
    await p('/api/join', { body: { code: JOIN } });
    const { commits } = (await p('/api/commits?date=2026-12-13')).body;
    expect(commits).toHaveLength(1);
    expect(commits[0]).toMatchObject({ robotId: 'mentors-green', subsystemId: 'leds', stepId: 'rapid-prototype', sections: { did: 'called showAlliance' } });
  });
  it('commits are not readable without joining', async () => {
    expect((await phone()('/api/commits')).status).toBe(401);
  });
});

describe('robot profiles and the notebook', () => {
  const post = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${INGEST}` }, body: JSON.stringify(body) }, env);
  const repo = 'BC4HSTEM/bc4hstem-2026-2027-biobuzz';
  const mentors = (motorType: string) => ({ id: 'mentors', mechanisms: [{ type: 'motor', name: 'intake', motorType }] });

  it("keeps the robot's own main-branch profile over a copy from main", async () => {
    const send = async (branch: string, motor: string) =>
      ((await (await post('/api/ingest/profiles', { repo, branch, profiles: [{ robotId: 'mentors', profile: mentors(motor) }, { robotId: 'nobot', profile: {} }] })).json()) as Record<string, any>).profiles;
    expect((await send('main', 'A'))[0]).toMatchObject({ saved: true });
    expect((await send('bots/mentors/green/main', 'B'))[0]).toMatchObject({ robotId: 'mentors-green', saved: true });   // "mentors" is mentors-green's alias
    expect((await send('main', 'C'))[0]).toMatchObject({ saved: false, reason: 'keeping the copy from bots/mentors/green/main' });
    expect((await send('main', 'C'))[1]).toMatchObject({ saved: false, reason: 'not a robot in shoptalk.config.json' });

    const p = phone();
    await p('/api/join', { body: { code: JOIN } });
    const r = (await p('/api/robots/mentors/mechanisms')).body;   // the old id still opens it
    expect(r.source.branch).toBe('bots/mentors/green/main');
    expect(r.mechanisms[0]).toMatchObject({ name: 'intake', subsystemId: 'intake', facts: [['Motor type', 'B']] });
    expect((await p('/api/robots/green/mechanisms')).body).toMatchObject({ source: null, mechanisms: [] });
  });

  it('serves notebook days for a season, and lists seasons', async () => {
    const p = phone();
    await p('/api/join', { body: { code: JOIN } });
    const nb = (await p('/api/notebook?season=2026-2027')).body;
    expect(nb.season).toBe('2026-2027');
    const day = nb.days.find((d: { date: string }) => d.date === '2026-12-13');
    expect(day.counts.commits).toBeGreaterThan(0);
    expect(day.overview).toMatch(/logged/);
    expect((await p('/api/notebook?season=2026')).status).toBe(400);
    expect((await p('/api/seasons')).body.seasons[0]).toMatchObject({ id: expect.stringMatching(/^\d{4}-\d{4}$/) });
    expect((await phone()('/api/notebook')).status).toBe(401);
  });

  it('exports the notebook as Markdown and CSV downloads, signed-in only', async () => {
    const p = phone();
    await p('/api/join', { body: { code: JOIN } });
    const md = await p('/api/export/notebook.md?season=2026-2027');
    expect(md.status).toBe(200);
    expect(md.headers.get('content-type')).toMatch(/^text\/markdown/);
    expect(md.headers.get('content-disposition')).toBe('attachment; filename="notebook-2026-2027.md"');
    expect(String(md.body)).toMatch(/^# BC4HSTEM Partytime \^s · Engineering notebook/);
    const csv = await p('/api/export/notebook.csv?season=2026-2027&from=2026-12-01&to=2026-12-31');
    expect(csv.headers.get('content-disposition')).toContain('notebook-2026-2027-2026-12-01-to-2026-12-31.csv');
    expect(String(csv.body).split('\r\n')[0]).toMatch(/^date,time,robot,mechanism,side,kind/);
    expect((await p('/api/export/notebook.pdf')).status).toBe(404);
    expect((await p('/api/export/notebook.csv?from=12-01')).status).toBe(400);
    expect((await phone()('/api/export/notebook.md')).status).toBe(401);
  });
});

describe('measurement routes', () => {
  it('saves once, lists with filters and elements, and lets mentors delete', async () => {
    const m = await mentorPhone();
    const kim = (await m('/api/admin/roster', { body: { name: 'Kim' } })).body.person;
    const p = phone();
    await p('/api/join', { body: { code: JOIN } });
    const body = { id: crypto.randomUUID(), kind: 'field', element: 'Hive', what: 'height', value: 30, unit: 'in', target: 30, tolerance: 0.25, authorId: kim.id, measuredAt: '2026-12-13T20:00:00Z' };
    expect((await p('/api/measurements', { body })).status).toBe(201);
    expect((await p('/api/measurements', { body })).body).toMatchObject({ created: false });
    expect((await p('/api/measurements', { body: { ...body, id: crypto.randomUUID(), authorId: 99999 } })).status).toBe(400);
    const list = (await p('/api/measurements?kind=field&season=2026-2027')).body;
    expect(list.measurements[0]).toMatchObject({ element: 'hive', author: 'Kim', value: 30 });
    expect(list.elements).toContain('hive');
    const nb = (await p('/api/notebook?season=2026-2027')).body;
    expect(nb.days.find((d: { date: string }) => d.date === '2026-12-13').field[0].element).toBe('hive');
    expect((await p(`/api/admin/measurements/${body.id}`, { method: 'DELETE' })).status).toBe(403);
    expect((await m(`/api/admin/measurements/${body.id}`, { method: 'DELETE' })).status).toBe(200);
  });
});

describe('Game Watch', () => {
  const page = readFileSync('test/fixtures/ftc-game-page.html', 'utf8');
  const later = page
    .replace('<a href="/ftc/game/manual-11">Section 11: Game Rules (G)</a>\n- Version TU13 (updated Dec 11, 2026)', '<a href="/ftc/game/manual-11">Section 11: Game Rules (G)</a>\n- Version TU14 (updated Dec 17, 2026)')
    .replace('<a href="/ftc/game/tu-13">', '<a href="/ftc/game/tu-14">Team Update 14</a>\n- Version TU14 (updated Dec 17, 2026)\n</li><li><a href="/ftc/game/tu-13">');
  const config = loadConfig({ ...teamConfig, plugins: { ...teamConfig.plugins, deliveries: [{ type: 'discord' }] } });
  const posted: string[] = [];
  const fakeWeb = (html: string, status = 200) =>
    (async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).startsWith('https://discord.test/')) {
        posted.push(JSON.parse(String(init?.body)).content);
        return new Response(null, { status: 204 });
      }
      return new Response(html, { status });
    }) as typeof fetch;

  it('saves a starting point first, then finds what changed, alerts, and serves it', async () => {
    const e = { ...env, DISCORD_WEBHOOK_URL: 'https://discord.test/hook' };
    expect(later).not.toBe(page);
    const first = await checkGame(e, config, fakeWeb(page), new Date('2026-12-13T23:00:00Z'));
    expect(first).toMatchObject({ ok: true, baseline: true, changes: [] });
    expect(await checkGame(e, config, fakeWeb('<p>down for maintenance</p>'))).toMatchObject({ ok: false, error: expect.stringMatching(/layout may have changed/) });
    expect(await checkGame(e, config, fakeWeb('', 503))).toMatchObject({ ok: false, error: expect.stringMatching(/answered 503/) });

    const second = await checkGame(e, config, fakeWeb(later), new Date('2026-12-18T00:00:00Z'));
    expect(second.changes.map((c) => c.path).sort()).toEqual(['/ftc/game/manual-11', '/ftc/game/tu-14']);
    expect(second.alerted).toEqual(['discord']);
    expect(posted[0]).toContain('Changed: Section 11: Game Rules (G), TU13 → TU14 (Dec 17, 2026)');
    expect(posted[0]).toContain('New: Team Update 14 (Dec 17, 2026)');

    const p = phone();
    await p('/api/join', { body: { code: JOIN } });
    const g = (await p('/api/game')).body;
    expect(g.state).toMatchObject({ ok: true, itemCount: 32 });
    expect(g.changes).toHaveLength(2);
    expect(g.documents.find((d: { path: string }) => d.path === '/ftc/game/manual-11')).toMatchObject({ version: 'TU14', group: 'Manual Sections' });
    expect((await p('/api/game?since=2026-12-18T00:00:00.000Z')).body.changes).toHaveLength(0);
    expect((await p('/api/admin/game/check', { body: {} })).status).toBe(403);
    expect((await phone()('/api/game')).status).toBe(200);
  });
});

describe('PARTY drafts (summarizer plug-in)', () => {
  const on = loadConfig({ ...teamConfig, privacy: { ...teamConfig.privacy, cloudAiAllowed: true }, plugins: { ...teamConfig.plugins, summarizer: { type: 'workers-ai' } } });
  const id = 'draft-test-1';
  // Drafts are made only for someone whose parent consent is ticked on the roster.
  let author = 0;
  beforeAll(async () => {
    author = (await env.DB.prepare("INSERT INTO roster (name, role, ai_consent) VALUES ('Drafty', 'student', 1) RETURNING id").first<{ id: number }>())!.id;
  });
  const seed = (transcript: string) =>
    env.DB.prepare(
      `INSERT OR REPLACE INTO captures (id, robot_id, subsystem_id, step_id, author, author_id, captured_at, session_date, season, track, note, has_audio, photo_count, transcript)
       VALUES (?, 'green', 'intake', 'pinpoint', 'Drafty', ?, '2026-12-13T20:00:00Z', '2026-12-13', '2026-2027', 'build', NULL, 1, 0, ?)`,
    ).bind(id, author, transcript).run();
  const row = () => env.DB.prepare('SELECT party, party_flags, party_model, party_error FROM captures WHERE id = ?').bind(id).first<Record<string, string | null>>();
  const ids = on.process.steps.map((s) => s.id);
  let sent = '';
  const ai = (answer: string) => ({ run: async (_m: string, input: { messages: { content: string }[] }) => ((sent = input.messages[1].content), { response: answer }) }) as unknown as Ai;

  it('is off unless the team allowed cloud AI and the binding exists', () => {
    const off = loadConfig({ ...teamConfig, privacy: { ...teamConfig.privacy, cloudAiAllowed: false }, plugins: { ...teamConfig.plugins, summarizer: { type: 'none' } } });
    expect(summarizerOn(off, { DB: env.DB, AI: ai('') })).toBeNull();
    expect(summarizerOn(on, { DB: env.DB })).toBeNull();
    expect(summarizerOn(on, { DB: env.DB, AI: ai('') })).toBe('@cf/openai/gpt-oss-120b');
  });
  it('makes no draft for someone whose parent consent is not ticked', async () => {
    await seed('intake jammed so we widened the gap from three to four centimeters');
    await env.DB.prepare('UPDATE roster SET ai_consent = 0 WHERE id = ?').bind(author).run();
    let asked = false;
    await draftParty({ DB: env.DB, AI: { run: async () => ((asked = true), { response: '{}' }) } as unknown as Ai }, on, id);
    expect(asked).toBe(false);
    expect((await row())!.party).toBeNull();
    await env.DB.prepare('UPDATE roster SET ai_consent = 1 WHERE id = ?').bind(author).run();
  });
  it('sends only the words, saves the draft and flags numbers the builder never said', async () => {
    await seed('intake jammed so we widened the gap from 3 to 4 centimeters and 9 of 10 went through');
    await draftParty({ DB: env.DB, AI: ai(JSON.stringify({ [ids[0]]: 'Intake jams.', [ids[3]]: '9 of 10 went through at 3000 rpm.' })) }, on, id);
    expect(sent).toBe('intake jammed so we widened the gap from 3 to 4 centimeters and 9 of 10 went through');
    expect(sent).not.toContain('Sam');
    const r = (await row())!;
    expect(JSON.parse(r.party!)[ids[0]]).toBe('Intake jams.');
    expect(JSON.parse(r.party_flags!)).toEqual(['3000']);
    expect(r.party_error).toBeNull();
  });
  it('records an unusable answer or an AI error instead of throwing', async () => {
    await seed('the launcher shots were landing short from the far zone today');
    await draftParty({ DB: env.DB, AI: ai('I cannot help with that.') }, on, id);
    expect((await row())!.party_error).toMatch(/not a usable entry/);
    const broken = { run: async () => { throw new Error('quota used up'); } } as unknown as Ai;
    await draftParty({ DB: env.DB, AI: broken }, on, id);
    expect((await row())!.party_error).toBe('quota used up');
  });
  it('drafts a note once, even when two callers ask at the same time', async () => {
    await seed('the windmill skipped a slot so we tightened the set screw and it fed all four');
    let calls = 0;
    const slow = { run: async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return { response: JSON.stringify({ [ids[0]]: 'Windmill skipped.' }) }; } } as unknown as Ai;
    await Promise.all([draftParty({ DB: env.DB, AI: slow }, on, id), draftParty({ DB: env.DB, AI: slow }, on, id)]);
    expect(calls).toBe(1);
    expect(JSON.parse((await row())!.party!)[ids[0]]).toBe('Windmill skipped.');
    await draftParty({ DB: env.DB, AI: slow }, on, id); // already drafted: left alone
    expect(calls).toBe(1);
    await draftParty({ DB: env.DB, AI: ai(JSON.stringify({ [ids[0]]: 'Redrafted.' })) }, on, id, undefined, { force: true }); // a mentor's redraft
    expect(JSON.parse((await row())!.party!)[ids[0]]).toBe('Redrafted.');
  });
  it('tries again when a draft was cut off before it saved anything', async () => {
    await seed('the launcher was slow to spin up after each shot so we raised the target speed');
    const now = '2026-12-17T10:00:00.000Z';
    await env.DB.prepare('UPDATE captures SET party_at = ? WHERE id = ?').bind('2026-12-17T09:58:00.000Z', id).run(); // started 2 min ago
    await draftParty({ DB: env.DB, AI: ai(JSON.stringify({ [ids[0]]: 'Too soon.' })) }, on, id, () => now);
    expect((await row())!.party).toBeNull(); // might still be running
    await env.DB.prepare('UPDATE captures SET party_at = ? WHERE id = ?').bind('2026-12-17T09:50:00.000Z', id).run(); // 10 min ago: cut off
    await draftParty({ DB: env.DB, AI: ai(JSON.stringify({ [ids[0]]: 'Slow spin-up.' })) }, on, id, () => now);
    expect(JSON.parse((await row())!.party!)[ids[0]]).toBe('Slow spin-up.');
  });
  it('the scheduled check drafts notes that missed theirs, and only those', async () => {
    await seed('intake rollers were too close so we moved them out a few millimetres');
    await env.DB.prepare(`UPDATE captures SET party = NULL, party_error = NULL, party_at = NULL, received_at = '2999-01-01 00:00:00' WHERE id = ?`).bind(id).run();
    const seen: string[] = [];
    const spy = { run: async (_m: string, input: { messages: { content: string }[] }) => (seen.push(input.messages[1].content), { response: JSON.stringify({ [ids[0]]: 'Rollers too close.' }) }) } as unknown as Ai;
    expect(await draftMissed({ DB: env.DB, AI: spy }, on, 'home', 1)).toBe(1);
    expect(seen).toEqual(['intake rollers were too close so we moved them out a few millimetres']);
    expect(JSON.parse((await row())!.party!)[ids[0]]).toBe('Rollers too close.');
    const off = loadConfig({ ...teamConfig, privacy: { ...teamConfig.privacy, cloudAiAllowed: false }, plugins: { ...teamConfig.plugins, summarizer: { type: 'none' } } });
    expect(await draftMissed({ DB: env.DB, AI: spy }, off)).toBe(0);
  });
  it('skips notes too short to sort', async () => {
    await seed('ok');
    await env.DB.prepare('UPDATE captures SET party = NULL, party_error = NULL WHERE id = ?').bind(id).run();
    await draftParty({ DB: env.DB, AI: ai('{}') }, on, id);
    expect((await row())!).toMatchObject({ party: null, party_error: null });
  });
});

describe('checking a PARTY entry', () => {
  it('saves the steps under a roster name, and the AI never redrafts it', async () => {
    const m = await mentorPhone();
    const riley = (await m('/api/admin/roster', { body: { name: 'Riley' } })).body.person;
    const p = phone('10.0.0.7');
    await p('/api/join', { body: { code: JOIN } });
    const c = capture(riley.id);
    await p('/api/captures', { body: c });
    const url = `/api/captures/${c.id}/party`;

    expect((await p(url, { method: 'PUT', body: { steps: { pinpoint: 'x' } } })).status).toBe(400); // no name
    expect((await p(url, { method: 'PUT', body: { steps: { nope: 'x' }, checkedById: riley.id } })).status).toBe(400);
    expect((await p(url, { method: 'PUT', body: { steps: { pinpoint: '  ' }, checkedById: riley.id } })).status).toBe(400);
    expect((await p('/api/captures/nope/party', { method: 'PUT', body: { steps: { pinpoint: 'x' }, checkedById: riley.id } })).status).toBe(404);

    const ok = await p(url, { method: 'PUT', body: { steps: { pinpoint: ' Gap too narrow. ', 'rapid-prototype': 'Widened to 4 cm.' }, checkedById: riley.id } });
    expect(ok.status).toBe(200);
    expect(ok.body.party).toMatchObject({ checkedBy: 'Riley', steps: { pinpoint: 'Gap too narrow.', analyze: '', 'rapid-prototype': 'Widened to 4 cm.' } });

    const on = loadConfig({ ...teamConfig, privacy: { ...teamConfig.privacy, cloudAiAllowed: true }, plugins: { ...teamConfig.plugins, summarizer: { type: 'workers-ai' } } });
    let called = false;
    await draftParty({ DB: env.DB, AI: { run: async () => ((called = true), { response: '{"pinpoint":"AI text"}' }) } as unknown as Ai }, on, c.id);
    expect(called).toBe(false);

    const nb = await p('/api/notebook?season=2026-2027');
    const entry = nb.body.days.flatMap((d: any) => d.robots.flatMap((r: any) => r.mechanisms.flatMap((x: any) => [...x.dev, ...x.build]))).find((e: any) => e.id === c.id);
    expect(entry.party).toMatchObject({ checkedBy: 'Riley', steps: { pinpoint: 'Gap too narrow.' } });
  });
});

describe('publishing notes to the team website', () => {
  it('only mentors publish, and only published notes are public', async () => {
    const m = await mentorPhone();
    const ana = (await m('/api/admin/roster', { body: { name: 'Ana' } })).body.person;
    const p = phone('10.0.0.77');
    await p('/api/join', { body: { code: JOIN } });
    const c = { ...capture(ana.id), note: 'Swapped the intake roller for a softer one' };
    await p('/api/captures', { body: c });

    const open = phone('10.0.0.78'); // not joined: like the website's sync
    const before = (await open('/api/public/notebook?season=2026-2027')).body;
    expect(before.entries.find((e: { id: string }) => e.id === c.id)).toBeUndefined();

    expect((await p(`/api/admin/captures/${c.id}/publish`, { method: 'PUT', body: { published: true } })).status).toBe(403);
    expect((await m(`/api/admin/captures/${c.id}/publish`, { method: 'PUT', body: { published: 'yes' } })).status).toBe(400);
    expect((await m('/api/admin/captures/nope/publish', { method: 'PUT', body: { published: true } })).status).toBe(404);
    const pub = await m(`/api/admin/captures/${c.id}/publish`, { method: 'PUT', body: { published: true } });
    expect(pub.body.publishedAt).toBeTruthy();

    const after = (await open('/api/public/notebook?season=2026-2027')).body;
    expect(after.entries.find((e: { id: string }) => e.id === c.id)).toMatchObject({
      date: '2026-12-13', robot: 'green', robotName: 'Green Bot', mechanism: 'intake', step: 'R', track: 'build',
      by: 'Ana', text: 'Swapped the intake roller for a softer one', party: null, photos: [],
    });
    // The mentor notebook shows it as published.
    const nb = (await m('/api/notebook?season=2026-2027')).body;
    expect(JSON.stringify(nb)).toContain(pub.body.publishedAt);

    await m(`/api/admin/captures/${c.id}/publish`, { method: 'PUT', body: { published: false } });
    expect((await open('/api/public/notebook?season=2026-2027')).body.entries.find((e: { id: string }) => e.id === c.id)).toBeUndefined();
  });

  it('refuses a note with no words, and has no photos without photo storage', async () => {
    const m = await mentorPhone();
    const ben = (await m('/api/admin/roster', { body: { name: 'Ben' } })).body.person;
    const c = { ...capture(ben.id), note: undefined, hasAudio: true };
    await m('/api/captures', { body: c });
    expect((await m(`/api/admin/captures/${c.id}/publish`, { method: 'PUT', body: { published: true } })).status).toBe(400);
    expect((await phone('10.0.0.79')(`/api/public/photos/${c.id}/0`)).status).toBe(404);
    expect((await phone('10.0.0.79')('/api/public/notebook?season=nope')).status).toBe(400);
  });
});

describe('Canva exports', () => {
  it('are for mentors, and carry only published notes', async () => {
    const m = await mentorPhone();
    const zoe = (await m('/api/admin/roster', { body: { name: 'Zoe' } })).body.person;
    const p = phone('10.0.0.88');
    await p('/api/join', { body: { code: JOIN } });
    const shown = { ...capture(zoe.id), note: 'Canva published note' };
    const hidden = { ...capture(zoe.id), note: 'Canva draft note' };
    await p('/api/captures', { body: shown });
    await p('/api/captures', { body: hidden });
    await m(`/api/admin/captures/${shown.id}/publish`, { method: 'PUT', body: { published: true } });

    expect((await p('/api/admin/export/canva.csv?season=2026-2027')).status).toBe(403);
    expect((await phone('10.0.0.89')('/api/admin/export/notepad.html')).status).toBe(401);
    expect((await m('/api/admin/export/canva.pdf')).status).toBe(404);
    expect((await m('/api/admin/export/canva.csv?from=12-01')).status).toBe(400);

    const csv = await m('/api/admin/export/canva.csv?season=2026-2027&from=2026-12-13&to=2026-12-13');
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-disposition')).toBe('attachment; filename="notebook-canva-2026-2027-2026-12-13-to-2026-12-13.csv"');
    expect(String(csv.body)).toMatch(/^\uFEFF?page,date,date_long,session_summary,bot,mechanism/);
    expect(String(csv.body)).toContain('Canva published note (Zoe)');
    expect(String(csv.body)).not.toContain('Canva draft note');

    const html = await m('/api/admin/export/notepad.html?season=2026-2027');
    expect(html.headers.get('content-type')).toMatch(/^text\/html/);
    expect(html.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(String(html.body)).toContain('Canva published note');
    expect(String(html.body)).not.toContain('Canva draft note');
  });
});

describe('photos and videos', () => {
  const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => i % 251);

  it('uploads, needs a mentor’s approval to be public, plays in pieces, and keeps videos out of Canva', async () => {
    expect(env.MEDIA, 'the test needs the local R2 bucket').toBeTruthy();
    const m = await mentorPhone();
    const cam = (await m('/api/admin/roster', { body: { name: 'Cam' } })).body.person;
    const p = phone('10.0.0.91');
    await p('/api/join', { body: { code: JOIN } });
    const c = { ...capture(cam.id), note: 'Media test note', photoCount: 1, videoCount: 1 };
    expect((await p('/api/captures', { body: c })).status).toBe(200);
    expect((await p('/api/captures', { body: { ...capture(cam.id), videoCount: 9 } })).status).toBe(400);

    const put = (kind: string, n: number, type: string, size: number) =>
      p(`/api/captures/${c.id}/${kind}/${n}`, { method: 'PUT', raw: bytes(size), headers: { 'content-type': type } });
    expect((await put('photos', 0, 'video/mp4', 10)).status).toBe(415);
    expect((await put('videos', 0, 'image/jpeg', 10)).status).toBe(415);
    expect((await put('videos', 1, 'video/mp4', 10)).status).toBe(400);
    expect((await put('photos', 0, 'image/jpeg', 500)).status).toBe(200);
    expect((await put('videos', 0, 'video/mp4', 1000)).status).toBe(200);

    // The team sees everything; strangers nothing.
    const photo = await p(`/api/media/${c.id}/photo/0`);
    expect(photo.status).toBe(200);
    expect((photo.body as unknown as Uint8Array).length).toBe(500);
    expect((await phone('10.0.0.92')(`/api/media/${c.id}/photo/0`)).status).toBe(401);
    expect((await p(`/api/media/${c.id}/audio/0`)).status).toBe(404);

    // Ranges, for iPhone Safari's video player.
    const part = await p(`/api/media/${c.id}/video/0`, { headers: { range: 'bytes=10-19' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 10-19/1000');
    expect(part.headers.get('accept-ranges')).toBe('bytes');
    expect([...(part.body as unknown as Uint8Array)]).toEqual([...bytes(1000).slice(10, 20)]);
    expect((await p(`/api/media/${c.id}/video/0`, { headers: { range: 'bytes=-100' } })).headers.get('content-range')).toBe('bytes 900-999/1000');
    expect((await p(`/api/media/${c.id}/video/0`, { headers: { range: 'bytes=5000-' } })).status).toBe(416);

    // Published but not approved: nothing public.
    await m(`/api/admin/captures/${c.id}/publish`, { method: 'PUT', body: { published: true } });
    const open = phone('10.0.0.93');
    expect((await open(`/api/public/photos/${c.id}/0`)).status).toBe(404);
    expect((await open(`/api/public/videos/${c.id}/0`)).status).toBe(404);
    const entry = () => open('/api/public/notebook?season=2026-2027').then((r) => r.body.entries.find((e: { id: string }) => e.id === c.id));
    expect(await entry()).toMatchObject({ photos: [], videos: [] });

    // Only mentors approve.
    expect((await p(`/api/admin/media/${c.id}/photo/0`, { method: 'PATCH', body: { approved: true } })).status).toBe(403);
    expect((await m(`/api/admin/media/${c.id}/photo/0`, { method: 'PATCH', body: { approved: 'yes' } })).status).toBe(400);
    expect((await m(`/api/admin/media/${c.id}/photo/7`, { method: 'PATCH', body: { approved: true } })).status).toBe(404);
    expect((await m(`/api/admin/media/${c.id}/photo/0`, { method: 'PATCH', body: { approved: true } })).body.approvedAt).toBeTruthy();
    expect((await m(`/api/admin/media/${c.id}/video/0`, { method: 'PATCH', body: { approved: true } })).status).toBe(200);

    expect((await open(`/api/public/photos/${c.id}/0`)).status).toBe(200);
    expect((await open(`/api/public/videos/${c.id}/0`, { headers: { range: 'bytes=0-1' } })).status).toBe(206);
    const e = await entry();
    expect(e.photos).toEqual([expect.stringMatching(new RegExp(`/api/public/photos/${c.id}/0$`))]);
    expect(e.videos).toEqual([expect.stringMatching(new RegExp(`/api/public/videos/${c.id}/0$`))]);

    // The notebook shows each item's approval; Canva gets the approved photo, never the video.
    expect(JSON.stringify((await m('/api/notebook?season=2026-2027')).body)).toContain('"kind":"video","n":0');
    const csv = String((await m('/api/admin/export/canva.csv?season=2026-2027')).body);
    expect(csv).toContain(`/api/public/photos/${c.id}/0`);
    expect(csv).not.toContain('/api/public/videos/');
    const html = String((await m('/api/admin/export/notepad.html?season=2026-2027')).body);
    expect(html).toContain(`/api/public/photos/${c.id}/0`);
    expect(html).not.toMatch(/videos\/|<video/);

    // Hidden again, or the note taken down: gone from the public routes.
    await m(`/api/admin/media/${c.id}/photo/0`, { method: 'PATCH', body: { approved: false } });
    expect((await open(`/api/public/photos/${c.id}/0`)).status).toBe(404);
    await m(`/api/admin/captures/${c.id}/publish`, { method: 'PUT', body: { published: false } });
    expect((await open(`/api/public/videos/${c.id}/0`)).status).toBe(404);
    expect((await open('/api/public/videos/nope/0')).status).toBe(404);
  }, 30_000);

  it('the migration keeps photos already on the website approved', async () => {
    const id = crypto.randomUUID();
    const draft = crypto.randomUUID();
    for (const [cid, pub] of [[id, '2026-12-14T01:00:00Z'], [draft, null]] as const) {
      await env.DB.prepare(
        `INSERT INTO captures (id, robot_id, step_id, author, captured_at, session_date, season, track, has_audio, photo_count, media, published_at)
         VALUES (?, 'green', 'test', 'Old', '2026-12-01T20:00:00Z', '2026-12-01', '2026-2027', 'build', 0, 2, ?, ?)`,
      )
        .bind(cid, JSON.stringify([`captures/${cid}/0.jpg`, `captures/${cid}/1.jpg`]), pub)
        .run();
    }
    const sql = readFileSync('migrations/0012_capture_media.sql', 'utf8').replace(/--.*$/gm, '');
    const backfill = sql.split(';').map((x) => x.trim()).find((x) => x.startsWith('INSERT'))!;
    await env.DB.prepare(backfill).run();
    const { results } = await env.DB.prepare('SELECT capture_id, n, key, approved_at FROM capture_media WHERE capture_id IN (?, ?) ORDER BY capture_id = ? DESC, n')
      .bind(id, draft, id)
      .all<{ capture_id: string; n: number; key: string; approved_at: string | null }>();
    expect(results.map((r) => [r.capture_id === id, r.n, r.key.endsWith(`${r.n}.jpg`), Boolean(r.approved_at)])).toEqual([
      [true, 0, true, true], [true, 1, true, true], [false, 0, true, false], [false, 1, true, false],
    ]);
  });
});

describe('personal PINs for some mentor areas', () => {
  it('students sign in with the starting PIN once, choose their own, and it opens only the areas ticked for them', async () => {
    const m = await mentorPhone();
    const lee = (await m('/api/admin/roster', { body: { name: 'Lee' } })).body.person;
    const s = phone('10.0.0.61');
    await s('/api/join', { body: { code: JOIN } });

    // No starting PIN yet: first sign-ins wait for a mentor.
    expect((await s('/api/signin', { body: { personId: lee.id, pin: '864209' } })).status).toBe(503);
    // Only mentors see or set the starting PIN, and it must be 6 digits; it is never sent back.
    expect((await s('/api/admin/starting-pin', { method: 'PUT', body: { pin: '864209' } })).status).toBe(403);
    expect((await m('/api/admin/starting-pin', { method: 'PUT', body: { pin: '12' } })).status).toBe(400);
    expect((await m('/api/admin/starting-pin')).body).toEqual({ ok: true, set: false });
    expect((await m('/api/admin/starting-pin', { method: 'PUT', body: { pin: '864209' } })).body).toEqual({ ok: true, set: true });
    expect(JSON.stringify((await m('/api/admin/starting-pin')).body)).not.toContain('864209');

    // First time: the starting PIN only asks for a PIN of their own; it signs no one in.
    expect((await s('/api/signin', { body: { personId: lee.id, pin: '000000' } })).status).toBe(401);
    expect((await s('/api/signin', { body: { personId: lee.id, pin: '864209' } })).body).toEqual({ ok: true, needNewPin: true });
    expect((await s('/api/me')).body.person).toBeNull();
    for (const bad of ['123', '864209', '111111', '123456', '987654']) {
      expect((await s('/api/signin', { body: { personId: lee.id, pin: '864209', newPin: bad } })).status).toBe(400);
    }
    const own = await s('/api/signin', { body: { personId: lee.id, pin: '864209', newPin: '502718' } });
    expect(own.body).toMatchObject({ ok: true, needNewPin: false });
    expect((await s('/api/me')).body).toMatchObject({ role: 'member', areas: [], accessName: 'Lee' });
    // Now the starting PIN no longer works for Lee; their own does.
    expect((await s('/api/signin', { body: { personId: lee.id, pin: '864209' } })).status).toBe(401);
    expect((await s('/api/signin', { body: { personId: lee.id, pin: '502718' } })).status).toBe(200);
    // A PIN alone (no name) is only ever the mentor PIN.
    expect((await s('/api/mentor', { body: { pin: '502718' } })).status).toBe(401);

    // Mentors tick areas; the roster says whether they chose a PIN, never the PIN.
    expect((await m(`/api/admin/roster/${lee.id}`, { method: 'PATCH', body: { areas: ['nope'] } })).status).toBe(400);
    const patched = (await m(`/api/admin/roster/${lee.id}`, { method: 'PATCH', body: { areas: ['website'] } })).body.person;
    expect(patched).toMatchObject({ hasPin: true, areas: ['website'] });
    // The everyday roster (for the name picker) says nothing about PINs.
    expect(JSON.stringify((await s('/api/roster')).body)).not.toContain('hasPin');
    expect((await s('/api/me')).body).toMatchObject({ role: 'member', areas: ['website'], accessName: 'Lee' });

    // Website area: publishing works. Everything else stays with mentors.
    const c = { ...capture(lee.id), note: 'Tested the softer roller' };
    await s('/api/captures', { body: c });
    expect((await s(`/api/admin/captures/${c.id}/publish`, { method: 'PUT', body: { published: true } })).status).toBe(200);
    expect((await s('/api/admin/export/canva.csv?season=2026-2027')).status).toBe(403);
    for (const path of ['/api/admin/roster', '/api/admin/sessions', '/api/admin/starting-pin']) expect((await s(path)).status).toBe(403);
    expect((await s(`/api/admin/roster/${lee.id}`, { method: 'PATCH', body: { areas: ['website', 'canva'] } })).status).toBe(403);

    // A mentor adds Canva: it works at once. Mentors see the phone as Lee's.
    await m(`/api/admin/roster/${lee.id}`, { method: 'PATCH', body: { areas: ['website', 'canva'] } });
    expect((await s('/api/admin/export/canva.csv?season=2026-2027')).status).toBe(200);
    expect((await m('/api/admin/sessions')).body.sessions.some((x: { accessName: string | null }) => x.accessName === 'Lee')).toBe(true);

    // Resetting to the starting PIN signs them out at once; their old PIN stops working and they choose again.
    await m(`/api/admin/roster/${lee.id}/pin`, { method: 'DELETE' });
    expect((await s('/api/me')).body.areas).toEqual([]);
    expect((await s(`/api/admin/captures/${c.id}/publish`, { method: 'PUT', body: { published: false } })).status).toBe(403);
    expect((await m('/api/admin/roster')).body.people.find((p: { id: number }) => p.id === lee.id).hasPin).toBe(false);
    expect((await s('/api/signin', { body: { personId: lee.id, pin: '502718' } })).status).toBe(401);
    expect((await s('/api/signin', { body: { personId: lee.id, pin: '864209' } })).body).toEqual({ ok: true, needNewPin: true });
  });
});

describe('teams (one ShopTalk for a whole program)', () => {
  // Runs last: once a second team exists, joining has to name a team.
  let fll: Awaited<ReturnType<typeof phone>>;
  it('only program admins add teams; a new FLL team starts from its kit', async () => {
    const member = phone('10.7.0.1');
    await member('/api/join', { body: { code: JOIN } });
    expect((await member('/api/admin/teams', { body: { name: 'Glow Getters', kit: 'FLL' } })).status).toBe(403);
    const admin = await mentorPhone();
    const made = await admin('/api/admin/teams', { body: { name: 'Glow Getters', kit: 'FLL' } });
    expect(made.status).toBe(201);
    expect(made.body.team).toMatchObject({ id: 'glow-getters', program: 'FLL', editable: true });
    expect(made.body.team.form.season).toEqual({ id: '2026-2027', name: 'BIOGLOW' });
    expect(made.body.team.form.robots.map((r: { id: string }) => r.id)).toEqual(['robot', 'innovation', 'core-values']);
    expect((await admin('/api/admin/teams', { body: { name: 'Glow Getters', kit: 'FLL' } })).status).toBe(409);
    const list = await phone('10.7.0.2')('/api/teams');
    expect(list.body.teams.map((t: { id: string }) => t.id)).toEqual(['glow-getters', 'home']);
  });
  it('the editor saves a form, checked like the config file; the home team stays in the file', async () => {
    const admin = await mentorPhone();
    const { body } = await admin('/api/admin/teams');
    const form = body.teams.find((t: { id: string }) => t.id === 'glow-getters').form;
    const saved = await admin('/api/admin/teams/glow-getters', { method: 'PUT', body: { ...form, number: '61234', topics: [...form.topics, { id: 'lift-arm', name: 'Lift arm' }] } });
    expect(saved.status).toBe(200);
    expect(saved.body.team).toMatchObject({ number: '61234' });
    const bad = await admin('/api/admin/teams/glow-getters', { method: 'PUT', body: { ...form, robots: [] } });
    expect(bad.status).toBe(400);
    expect((await admin('/api/admin/teams/home', { method: 'PUT', body: form })).status).toBe(400);
  });
  it('a new device picks its team when it joins, and sees only that team', async () => {
    expect((await phone('10.7.0.3')('/api/join', { body: { code: JOIN } })).body.error).toMatch(/Pick your team/);
    fll = phone('10.7.0.4');
    const joined = await fll('/api/join', { body: { code: JOIN, team: 'glow-getters' } });
    expect(joined.body.team).toMatchObject({ id: 'glow-getters', name: 'Glow Getters' });
    expect((await fll('/api/config')).body.team).toMatchObject({ id: 'glow-getters', program: 'FLL' });
    expect((await fll('/api/roster')).body.people).toEqual([]);
    expect((await fll('/api/quests')).status).toBe(404);
  });
  it("rosters, starting PINs and notes stay inside their team", async () => {
    const admin = await mentorPhone();
    expect((await admin('/api/team', { body: { team: 'glow-getters' } })).body.team.id).toBe('glow-getters');
    const sam = await admin('/api/admin/roster', { body: { name: 'Zuri' } });
    expect(sam.status).toBe(201);
    await admin('/api/admin/starting-pin', { method: 'PUT', body: { pin: '246810' } });
    // Home gets a Zuri too: names are unique within a team only.
    await admin('/api/team', { body: { team: 'home' } });
    const homeRoster = (await admin('/api/admin/roster')).body.people.map((p: { name: string }) => p.name);
    expect(homeRoster).not.toContain('Zuri');
    expect((await admin('/api/admin/roster', { body: { name: 'Zuri' } })).status).toBe(201);
    // The FLL device signs in as its own Zuri, with its own team's starting PIN.
    expect((await fll('/api/signin', { body: { personId: sam.body.person.id, pin: '246810' } })).body).toMatchObject({ ok: true, needNewPin: true });
    const note = { ...capture(sam.body.person.id), robotId: 'robot', subsystemId: 'lift-arm' };
    expect((await fll('/api/captures', { body: note })).status).toBe(200);
    expect((await fll('/api/captures?date=2026-12-13')).body.captures.map((x: { id: string }) => x.id)).toContain(note.id);
    expect((await admin('/api/captures?date=2026-12-13')).body.captures.map((x: { id: string }) => x.id)).not.toContain(note.id);
    // Another team's note can't be changed by id.
    expect((await admin(`/api/captures/${note.id}/transcript`, { method: 'PUT', body: { text: 'hi' } })).status).toBe(404);
  });
  it('FLL notes can name missions from the team list, and print by rubric row', async () => {
    const roster = (await fll('/api/roster')).body.people;
    const id = roster[0].id;
    const bad = await fll('/api/captures', { body: { ...capture(id), robotId: 'robot', missions: ['m99'] } });
    expect(bad.body.errors.join(' ')).toMatch(/unknown mission "m99"/);
    const good = { ...capture(id), robotId: 'robot', subsystemId: 'attachments', stepId: 'pinpoint', note: 'Arm misses M03 when the battery is low', missions: ['m03'] };
    expect((await fll('/api/captures', { body: good })).status).toBe(200);
    const page = await fll('/api/export/judging.html?season=2026-2027');
    expect(page.status).toBe(200);
    expect(page.body).toContain('Arm misses M03 when the battery is low');
    expect(page.body).toContain('M03 Flip the Rock');
    const admin0 = await mentorPhone();
    await admin0('/api/team', { body: { team: 'glow-getters' } });
    // Canva gets published notes only.
    const csv = () => admin0('/api/admin/export/judging-canva.csv?season=2026-2027').then((r) => String(r.body));
    expect(await csv()).not.toContain('Arm misses M03');
    await admin0(`/api/admin/captures/${good.id}/publish`, { method: 'PUT', body: { published: true } });
    const rows = (await csv()).split('\r\n');
    expect(rows[0]).toBe('area,row,row_ref,asks,evidence,count,team_members,notebooks,missions,dates');
    expect(rows.find((r) => r.startsWith('Robot Design,Identify,'))).toContain('Arm misses M03 when the battery is low');
    expect(rows.find((r) => r.startsWith('Robot Design,Identify,'))).toContain('M03 Flip the Rock');
    expect(rows).toHaveLength(13); // header, 2 areas × 5 rows, Core Values, trailing newline
    // Published, the website's feed names the mission too.
    const admin = await mentorPhone();
    await admin('/api/team', { body: { team: 'glow-getters' } });
    expect((await admin(`/api/admin/captures/${good.id}/publish`, { method: 'PUT', body: { published: true } })).status).toBe(200);
    const feed = (await phone('10.7.0.6')('/api/public/notebook?season=2026-2027&team=glow-getters')).body;
    expect(feed.entries.find((e: { id: string }) => e.id === good.id).missions).toEqual([{ code: 'M03', name: 'Flip the Rock' }]);
  });
  it('a team logo can be replaced (new link, new picture) and removed', async () => {
    const admin = await mentorPhone();
    const png = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, n]);
    const logo = async () => (await phone('10.7.0.8')('/api/teams')).body.teams.find((t: { id: string }) => t.id === 'glow-getters').logo as string | null;
    const first = await admin('/api/admin/teams/glow-getters/logo', { method: 'PUT', raw: png(1), headers: { 'content-type': 'image/png' } });
    expect(first.status).toBe(200);
    const link1 = await logo();
    expect(link1).toMatch(/^\/api\/teams\/glow-getters\/logo\?v=logo-\d+\.png$/);
    expect(link1).toBe(first.body.logo);
    await new Promise((r) => setTimeout(r, 5));
    await admin('/api/admin/teams/glow-getters/logo', { method: 'PUT', raw: png(2), headers: { 'content-type': 'image/png' } });
    const link2 = await logo();
    expect(link2).not.toBe(link1);
    const got = await phone('10.7.0.8')(link2!);
    expect(Array.from(got.body as unknown as Uint8Array)).toEqual(Array.from(png(2)));
    expect(got.headers.get('cache-control')).toContain('immutable');
    // An old link shows the current logo, and isn't kept long.
    expect((await phone('10.7.0.8')(link1!)).headers.get('cache-control')).toBe('public, max-age=60');
    expect((await fll('/api/admin/teams/glow-getters/logo', { method: 'DELETE' })).status).toBe(403);
    expect((await admin('/api/admin/teams/glow-getters/logo', { method: 'DELETE' })).body).toEqual({ ok: true, logo: null });
    expect(await logo()).toBeNull();
    expect((await phone('10.7.0.8')('/api/teams/glow-getters/logo')).status).toBe(404);
    // Partytime ^s (home) shows its carrot until a logo is uploaded.
    const home = (await phone('10.7.0.8')('/api/teams')).body.teams.find((t: { id: string }) => t.id === 'home');
    expect(home.logo).toBe('/partytime-logo.png');
  });
  it("FLL Home shows FIRST's newest Challenge Updates; FTC doesn't", async () => {
    const page = (updated: string) => async () =>
      new Response(`<li><a href="https://firstinspires.blob.core.windows.net/fll/challenge/2026-27/fll-challenge-bioglow-updates.pdf" rel="noopener">Challenge Updates (updated ${updated})</a></li>`);
    const first = await checkFllUpdates(env, page('10/14/26') as typeof fetch, new Date('2026-10-01T00:00:00Z'));
    expect(first).toMatchObject({ ok: true, changed: true, updated: '10/14/26' });
    // Same link a month later: not new any more.
    expect(await checkFllUpdates(env, page('10/14/26') as typeof fetch, new Date('2026-11-01T00:00:00Z'))).toMatchObject({ changed: false });
    expect((await fll('/api/config')).body.challengeUpdates).toMatchObject({ updated: '10/14/26', isNew: false });
    await checkFllUpdates(env, page('1/5/27') as typeof fetch);
    expect((await fll('/api/config')).body.challengeUpdates).toEqual({
      url: 'https://firstinspires.blob.core.windows.net/fll/challenge/2026-27/fll-challenge-bioglow-updates.pdf', updated: '1/5/27', isNew: true,
    });
    expect((await phone('10.7.0.7')('/api/config')).body.challengeUpdates).toBeNull();
    expect(await checkFllUpdates(env, (async () => new Response('nothing here')) as typeof fetch)).toMatchObject({ ok: false });
  });
  it('a member device cannot switch teams; the website reads a team with ?team=', async () => {
    expect((await fll('/api/team', { body: { team: 'home' } })).status).toBe(403);
    const web = phone('10.7.0.5');
    expect((await web('/api/public/notebook?team=glow-getters')).body).toMatchObject({ teamId: 'glow-getters', team: 'Glow Getters' });
    expect((await web('/api/public/notebook?team=nope')).status).toBe(404);
  });
  it("a team mentor signs in with their own PIN and runs their team, but not the program", async () => {
    const admin = await mentorPhone();
    await admin('/api/team', { body: { team: 'glow-getters' } });
    const kay = (await admin('/api/admin/roster', { body: { name: 'Kay', role: 'mentor' } })).body.person;
    // No starting PIN for mentors: students know it.
    expect((await fll('/api/signin', { body: { personId: kay.id, pin: '246810' } })).body.error).toMatch(/own PIN/);
    const { pin } = (await admin(`/api/admin/roster/${kay.id}/mentor-pin`, { method: 'POST' })).body;
    expect(pin).toMatch(/^\d{6}$/);
    expect((await fll('/api/signin', { body: { personId: kay.id, pin } })).body).toMatchObject({ ok: true, needNewPin: false });
    expect((await fll('/api/me')).body).toMatchObject({ role: 'mentor', admin: false, person: { name: 'Kay' } });
    const roster = await fll('/api/admin/roster');
    expect(roster.status).toBe(200);
    const zuri = roster.body.people.find((p: { name: string }) => p.name === 'Zuri');
    expect(zuri.aiConsent).toBe(false);
    expect((await fll(`/api/admin/roster/${zuri.id}`, { method: 'PATCH', body: { aiConsent: true } })).body.person.aiConsent).toBe(true);
    expect((await fll('/api/admin/teams')).status).toBe(403);
    expect((await fll('/api/admin/alumni')).status).toBe(403);
    expect((await fll('/api/team', { body: { team: 'home' } })).status).toBe(403);
    // A mentor PIN only works on its own team's devices.
    await admin('/api/team', { body: { team: 'home' } });
    expect((await admin('/api/admin/roster')).body.people.some((p: { name: string }) => p.name === 'Kay')).toBe(false);
  });
});
