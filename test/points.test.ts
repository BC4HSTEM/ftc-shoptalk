/**
 * Team points: the rules (src/shared/points.ts) and the routes, against a local in-memory D1 with all migrations.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import rawConfig from '../shoptalk.config.json';
import { loadConfig } from '../src/shared/config/load';
import { byBot, commitPerson, earnedBadges, levelFor, myPoints, nextSteps, publicPoints, teamPoints, type Activity } from '../src/shared/points';
import { app, type Env } from '../src/worker/index';

const config = loadConfig(rawConfig);
const steps = config.process.steps;
const [P, A, R, T, Y] = steps.map((s) => s.id);
const act = (personId: number, kind: Activity['kind'], robotId: string | null = 'green', topic: string | null = 'intake', stepId: string | null = R): Activity => ({
  personId,
  kind,
  robotId,
  topic,
  stepId,
});

describe('points rules', () => {
  it('levels go up with points and say how far the next one is', () => {
    expect(levelFor(0)).toEqual({ name: 'Seed', next: { name: 'Sprout', needed: 20 } });
    expect(levelFor(20).name).toBe('Sprout');
    expect(levelFor(99)).toEqual({ name: 'Seedling', next: { name: 'Leafy', needed: 1 } });
    expect(levelFor(10_000)).toEqual({ name: 'Golden Carrot', next: null });
  });

  it('rolls up by robot, then topic, with "no robot" and "no topic" last', () => {
    const list = [act(1, 'capture'), act(1, 'commit', 'green', 'shooter'), act(1, 'commit', 'green', 'shooter'), act(2, 'task', 'orange', null), act(1, 'commit', null, null)];
    expect(byBot(list)).toEqual([
      { robotId: 'green', points: 15, topics: [{ topic: 'shooter', points: 10 }, { topic: 'intake', points: 5 }] },
      { robotId: 'orange', points: 10, topics: [{ topic: null, points: 10 }] },
      { robotId: null, points: 5, topics: [{ topic: null, points: 5 }] },
    ]);
  });

  it('gives badges for firsts, both tracks and every PARTY step', () => {
    const ctx = { profile: [], hasGithub: true };
    expect(earnedBadges([act(1, 'capture')], steps, ctx)).toEqual(['first-note']);
    const all = [P, A, R, T, Y].map((s) => act(1, 'capture', 'green', 'intake', s));
    expect(earnedBadges([...all, act(1, 'commit')], steps, ctx)).toEqual(['first-note', 'first-commit', 'both-tracks', 'full-party']);
    expect(earnedBadges([], steps, { profile: ['teamRole', 'seasons', 'fllYears', 'futurePlans', 'photo', 'items'], hasGithub: false })).toEqual(['profile-done']);
  });

  it('suggests at most three easy next steps, and asks for a GitHub username before commits', () => {
    const next = nextSteps([], steps, { profile: [], hasGithub: false });
    expect(next).toHaveLength(3);
    expect(next[0].path).toBe('/team/me');
    expect(next[2].text).toMatch(/GitHub username/);
    const later = nextSteps([act(1, 'capture'), act(1, 'commit')], steps, { profile: ['teamRole', 'seasons', 'fllYears', 'futurePlans', 'photo', 'items'], hasGithub: true });
    expect(later[0].text).toMatch(/^Try a P entry/);
  });

  it('team view lists contributors alphabetically with no numbers; only mentors see each person', () => {
    const people = [
      { id: 1, name: 'Zion', active: true },
      { id: 2, name: 'Ada', active: true },
      { id: 3, name: 'Old', active: false },
    ];
    const list = [act(1, 'capture'), act(2, 'capture'), act(3, 'capture')];
    const t = teamPoints('2026-2027', list, people, false);
    expect(t.points).toBe(15);
    expect(t.bots[0].contributors).toEqual(['Ada', 'Zion']);
    expect(t.people).toBeUndefined();
    expect(teamPoints('2026-2027', list, people, true).people).toEqual([
      { name: 'Ada', points: 5, level: 'Seed' },
      { name: 'Zion', points: 5, level: 'Seed' },
    ]);
    expect(JSON.stringify(publicPoints('2026-2027', list))).not.toMatch(/Ada|Zion|personId/);
  });

  it('matches commits by GitHub username first, then by name or its first word', () => {
    const roster = [
      { id: 1, name: 'Zion', githubLogin: 'zion-carrot' },
      { id: 2, name: 'Rae', githubLogin: null },
    ];
    expect(commitPerson('BC4HSTEM', 'Zion-Carrot', roster)).toBe(1);
    expect(commitPerson('rae', null, roster)).toBe(2);
    expect(commitPerson('Rae Smith', 'someone-else', roster)).toBe(2);
    expect(commitPerson('DESKTOP-AUURQ7F\\BC4HSTEM', null, roster)).toBeNull();
  });

  it('myPoints adds it all up', () => {
    const m = myPoints('2026-2027', 'Ada', [act(2, 'capture'), act(2, 'published'), act(2, 'profile', null, null, null)], steps, { profile: ['teamRole'], hasGithub: true });
    expect(m.points).toBe(12);
    expect(m.kinds.map((k) => k.kind)).toEqual(['capture', 'published', 'profile']);
    expect(m.badges.find((b) => b.id === 'on-the-website')?.earned).toBe(true);
  });
});

// ---------------------------------------------------------------- routes

const JOIN = 'Carrot-Hive-42';
const PIN = '7319';
const INGEST = 'i'.repeat(32);
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  env = { ...proxy.env, JOIN_CODE: JOIN, MENTOR_PIN: PIN, INGEST_TOKEN: INGEST };
  for (const f of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${f}`, 'utf8').replace(/--.*$/gm, '');
    await env.DB.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)));
  }
}, 30_000);
afterAll(() => proxy?.dispose());

function browser(ip: string) {
  const jar = new Map<string, string>();
  return async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await app.request(
      path,
      {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      },
      env,
    );
    for (const set of res.headers.getSetCookie()) {
      const [k, v] = set.split(';')[0].split('=');
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
}

describe('points routes', () => {
  it('a student sees their own points; the team sees totals; the website sees no names', async () => {
    const m = browser('10.9.0.1');
    await m('/api/join', { body: { code: JOIN } });
    await m('/api/mentor', { body: { pin: PIN } });
    const ada = (await m('/api/admin/roster', { body: { name: 'Ada' } })).body.person.id as number;
    await m(`/api/admin/roster/${ada}`, { method: 'PATCH', body: { githubLogin: 'ada-bc4h' } });
    await m('/api/admin/starting-pin', { method: 'PUT', body: { pin: '864209' } });

    // Ada's shop note (published on the website) and measurement, then a commit GitHub says she pushed.
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO captures (id, robot_id, subsystem_id, step_id, author, author_id, captured_at, session_date, season, published_at)
         VALUES ('c1', 'green', 'intake', ?, 'Ada', ?, '2026-12-20T20:00:00Z', '2026-12-20', '2026-2027', '2026-12-21T00:00:00Z')`,
      ).bind(R, ada),
      env.DB.prepare(
        `INSERT INTO measurements (id, season, kind, robot_id, subsystem_id, what, value, unit, author, author_id, measured_at, session_date)
         VALUES ('m1', '2026-2027', 'mechanism', 'green', 'intake', 'roller gap', 4, 'cm', 'Ada', ?, '2026-12-20T20:00:00Z', '2026-12-20')`,
      ).bind(ada),
    ]);
    const ingest = await app.request(
      '/api/ingest/commits',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${INGEST}` },
        body: JSON.stringify({
          repo: 'BC4HSTEM/bc4hstem-2026-2027-biobuzz',
          branch: 'bots/green/main',
          commits: [{ sha: 'bbbbbbb1', message: 'T(intake): time the intake\n\nResult: 0.8 s', author: 'BC4HSTEM', login: 'ada-bc4h', timestamp: '2026-12-20T21:00:00Z' }],
        }),
      },
      env,
    );
    expect(ingest.status).toBe(200);

    const pc = browser('10.9.0.2');
    await pc('/api/join', { body: { code: JOIN } });
    expect((await pc('/api/points/me')).status).toBe(401);
    await pc('/api/signin', { body: { personId: ada, pin: '864209', newPin: '271828' } });
    const me = (await pc('/api/points/me')).body;
    expect(me).toMatchObject({ ok: true, name: 'Ada', points: 5 + 5 + 3 + 5, level: { name: 'Seed' } });
    expect(me.bots[0]).toMatchObject({ robotId: 'green', points: 18, topics: [{ topic: 'intake', points: 18 }] });
    expect(me.badges.filter((b: { earned: boolean }) => b.earned).map((b: { id: string }) => b.id)).toEqual(['first-note', 'on-the-website', 'first-commit', 'both-tracks']);

    const team = (await pc('/api/points/team')).body;
    expect(team).toMatchObject({ points: 18, bots: [{ robotId: 'green', contributors: ['Ada'] }] });
    expect(team.people).toBeUndefined();
    expect((await m('/api/points/team')).body.people).toEqual([{ name: 'Ada', points: 18, level: 'Seed' }]);

    const site = await app.request('/api/public/points?season=2026-2027', {}, env);
    const text = await site.text();
    expect(site.status).toBe(200);
    expect(text).not.toMatch(/Ada|ada-bc4h/);
    expect(JSON.parse(text)).toMatchObject({ points: 18, bots: [{ robotId: 'green', points: 18 }] });
    expect((await app.request('/api/public/points?season=nope', {}, env)).status).toBe(400);
  });
});
