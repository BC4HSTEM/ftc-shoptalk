/**
 * ShopTalk Quest Q2: GitHub moves the steps. The rules (src/shared/questEvents.ts), then the ingest routes against a
 * local in-memory D1 with all migrations.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { app, type Env } from '../src/worker/index';
import { describeEvent, placeBranch, sideQuestCheck, taskOf, taskStatusAfter, wrongAccount } from '../src/shared/questEvents';

const robots = [{ id: 'green' }, { id: 'orange' }, { id: 'mentors-green', branchRoot: 'bots/mentors/green' }];

describe('where a branch belongs', () => {
  it('finds the robot and the folder', () => {
    expect(placeBranch('bots/green/main', robots)).toEqual({ robotId: 'green', kind: 'base', rest: '' });
    expect(placeBranch('bots/green/quest/turret', robots)).toEqual({ robotId: 'green', kind: 'quest', rest: 'turret' });
    expect(placeBranch('bots/orange/self/led-colors', robots)).toEqual({ robotId: 'orange', kind: 'self', rest: 'led-colors' });
    expect(placeBranch('bots/mentors/green/task/turret-aim', robots)).toEqual({ robotId: 'mentors-green', kind: 'task', rest: 'turret-aim' });
    expect(placeBranch('robots/blue/quest/arm', [{ id: 'blue' }], 'robots/{robot}')).toMatchObject({ robotId: 'blue', kind: 'quest' });
  });
  it('ignores branches outside the quest folders', () => {
    for (const b of ['main', 'bots/green/feature/sync-x', 'bots/green/quest/', 'bots/purple/quest/x']) expect(placeBranch(b, robots)).toBeNull();
  });
  it('splits a task branch with the longest quest slug that fits', () => {
    expect(taskOf('turret-aim-math', ['turret', 'shooter'])).toEqual({ questSlug: 'turret', taskSlug: 'aim-math' });
    expect(taskOf('turret-aim-math', ['turret', 'turret-aim'])).toEqual({ questSlug: 'turret-aim', taskSlug: 'math' });
    expect(taskOf('turret', ['turret'])).toBeNull();
    expect(taskOf('intake-x', ['turret'])).toBeNull();
  });
});

describe('moving a task along', () => {
  const claimed = { status: 'claimed' as const, coderId: 7 };
  it('pull request opened → review; merged → done; closed → back to its coder', () => {
    expect(taskStatusAfter(claimed, { event: 'pr', action: 'opened' })).toBe('review');
    expect(taskStatusAfter({ status: 'review', coderId: 7 }, { event: 'pr', action: 'closed', merged: true })).toBe('done');
    expect(taskStatusAfter({ status: 'review', coderId: 7 }, { event: 'pr', action: 'closed', merged: false })).toBe('claimed');
    expect(taskStatusAfter({ status: 'review', coderId: null }, { event: 'pr', action: 'closed', merged: false })).toBe('open');
  });
  it('pushes, reviews and checks never move it, and done stays done', () => {
    for (const event of ['push', 'review', 'checks'] as const) expect(taskStatusAfter(claimed, { event })).toBe('claimed');
    expect(taskStatusAfter({ status: 'done', coderId: 7 }, { event: 'pr', action: 'reopened' })).toBe('done');
  });
});

describe('the side quest check', () => {
  const head = placeBranch('bots/orange/self/led-colors', robots);
  const main = placeBranch('bots/orange/main', robots);
  it('only looks at side quest branches going to the team', () => {
    expect(sideQuestCheck(placeBranch('bots/orange/task/a-b', robots), main, null).applies).toBe(false);
    expect(sideQuestCheck(head, placeBranch('bots/orange/self/other', robots), null).applies).toBe(false);
  });
  it('passes once a mentor approves it, and says how to get there until then', () => {
    expect(sideQuestCheck(head, main, { kind: 'team', status: 'open', title: 'LED colors' })).toMatchObject({ applies: true, allowed: true });
    const wait = sideQuestCheck(head, main, { kind: 'self', status: 'proposed', title: 'LED colors' });
    expect(wait).toMatchObject({ applies: true, allowed: false });
    expect(wait.message).toMatch(/Propose to the team/);
    expect(sideQuestCheck(head, null, null)).toMatchObject({ applies: true, allowed: false });
  });
});

describe('work from someone else\'s GitHub account', () => {
  const base = { action: null, login: 'theo-x', coderLogin: 'Rae-BC4H' };
  it('flags pushes and opened pull requests from an account that is not the coder\'s', () => {
    expect(wrongAccount({ ...base, event: 'push' })).toBe(true);
    expect(wrongAccount({ ...base, event: 'pr', action: 'opened' })).toBe(true);
    expect(wrongAccount({ ...base, event: 'push', login: 'rae-bc4h' })).toBe(false); // case doesn't matter
  });
  it('leaves merges, reviews and checks alone, and needs both usernames', () => {
    expect(wrongAccount({ ...base, event: 'pr', action: 'closed' })).toBe(false);
    expect(wrongAccount({ ...base, event: 'review' })).toBe(false);
    expect(wrongAccount({ ...base, event: 'checks' })).toBe(false);
    expect(wrongAccount({ ...base, event: 'push', coderLogin: null })).toBe(false);
    expect(wrongAccount({ ...base, event: 'push', login: null })).toBe(false);
  });
});

describe('words for the quest page', () => {
  const e = { action: null, state: null, merged: null, prNumber: null, commits: null, created: null };
  it('says what happened in plain words', () => {
    expect(describeEvent({ ...e, event: 'push', commits: 1, created: 1 })).toBe('Branch made and pushed 1 commit');
    expect(describeEvent({ ...e, event: 'push', commits: 3 })).toBe('Pushed 3 commits');
    expect(describeEvent({ ...e, event: 'pr', action: 'closed', merged: 1, prNumber: 12 })).toBe('Pull request #12 merged');
    expect(describeEvent({ ...e, event: 'review', state: 'changes_requested' })).toBe('Review: changes asked for');
    expect(describeEvent({ ...e, event: 'checks', state: 'failure' })).toBe('Robot checks failed');
  });
});

// ---------------------------------------------------------------- the routes

const JOIN = 'Carrot-Hive-42';
const PIN = '7319';
const TOKEN = 'g'.repeat(32);
const REPO = 'BC4HSTEM/bc4hstem-2026-2027-biobuzz';

let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;
beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  env = { ...proxy.env, JOIN_CODE: JOIN, MENTOR_PIN: PIN, INGEST_TOKEN: TOKEN };
  for (const f of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${f}`, 'utf8').replace(/--.*$/gm, '');
    await env.DB.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)));
  }
}, 30_000);
afterAll(() => proxy?.dispose());

function device(ip: string) {
  let cookie = '';
  return async (path: string, body?: unknown, method?: string) => {
    const res = await app.request(
      path,
      {
        method: method ?? (body === undefined ? 'GET' : 'POST'),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    );
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
}
async function github(path: string, body: unknown, token = TOKEN) {
  const res = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) }, env);
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}
const event = (e: Record<string, unknown>) => github('/api/ingest/github', { repo: REPO, ...e });

describe('GitHub events on quest branches', () => {
  it('needs the ingest token and the team repo', async () => {
    expect((await github('/api/ingest/github', { repo: REPO, event: 'push', branch: 'bots/green/main' }, 'nope')).status).toBe(401);
    expect((await event({ repo: 'someone/else', event: 'push', branch: 'bots/green/main' })).status).toBe(400);
    expect((await event({ event: 'merge', branch: 'bots/green/main' })).status).toBe(400);
  });

  it('a task moves to review and done on its own, and the quest page shows what happened', async () => {
    const m = device('10.2.0.9');
    await m('/api/join', { code: JOIN });
    await m('/api/mentor', { pin: PIN });
    const q = (await m('/api/quests', { robotId: 'orange', title: 'Intake wheels', problem: 'The intake servos do nothing.', doneWhen: 'Both wheels pull in.' })).body;
    const task = (await m(`/api/quests/${q.id}/tasks`, { title: 'Servos in Intake' })).body;
    expect(task.branch).toBe('bots/orange/task/intake-wheels-servos-in-intake');

    expect((await event({ event: 'push', branch: task.branch, created: true, commits: 2, login: 'rae-codes' })).body.match).toMatchObject({ taskId: task.id, place: 'task' });
    const opened = await event({ event: 'pr', action: 'opened', branch: task.branch, base: q.branch, number: 14, url: 'https://github.com/x/y/pull/14' });
    expect(opened.body.match).toMatchObject({ taskStatus: 'review' });
    await event({ event: 'checks', branch: task.branch, state: 'success', sha: 'abc1234' });
    await event({ event: 'review', branch: task.branch, state: 'approved', number: 14 });
    expect((await event({ event: 'pr', action: 'closed', merged: true, branch: task.branch, base: q.branch, number: 14 })).body.match.taskStatus).toBe('done');
    // The quest branch's own push is kept too, without a task.
    expect((await event({ event: 'push', branch: q.branch, commits: 1 })).body.match).toMatchObject({ questId: q.id, taskId: null, place: 'quest' });
    // Branches ShopTalk doesn't know are ignored.
    expect((await event({ event: 'push', branch: 'bots/orange/task/nothing-here' })).body.match).toBeNull();
    expect((await event({ event: 'push', branch: 'main' })).body.match).toBeNull();

    const detail = (await m(`/api/quests/${q.id}`)).body;
    expect(detail.tasks[0].status).toBe('done');
    expect(detail.events.map((e: any) => [e.event, e.taskId != null])).toEqual([
      ['push', false],
      ['pr', true],
      ['review', true],
      ['checks', true],
      ['pr', true],
      ['push', true],
    ]);
  });

  it("the quest page knows the coder's GitHub account, so another account's push stands out", async () => {
    const m = device('10.2.0.11');
    await m('/api/join', { code: JOIN });
    await m('/api/mentor', { pin: PIN });
    const ana = (await m('/api/admin/roster', { name: 'Ana' })).body.person.id;
    // Mentors save the username; bad ones and duplicates are refused; a leading @ is dropped.
    expect((await m(`/api/admin/roster/${ana}`, { githubLogin: 'not a login!' }, 'PATCH')).status).toBe(400);
    expect((await m(`/api/admin/roster/${ana}`, { githubLogin: '@ana-bc4h' }, 'PATCH')).body.person.githubLogin).toBe('ana-bc4h');
    const other = (await m('/api/admin/roster', { name: 'Bo' })).body.person.id;
    expect((await m(`/api/admin/roster/${other}`, { githubLogin: 'ANA-bc4h' }, 'PATCH')).status).toBe(409);
    // The everyday roster doesn't carry it.
    expect(JSON.stringify((await m('/api/roster')).body)).not.toContain('ana-bc4h');

    await m('/api/admin/starting-pin', { pin: '864209' }, 'PUT');
    const q = (await m('/api/quests', { robotId: 'green', title: 'Shooter speed', problem: 'Shots fall short.', doneWhen: 'Five in a row land.' })).body;
    const task = (await m(`/api/quests/${q.id}/tasks`, { title: 'Read the flywheel speed' })).body;
    const pc = device('10.2.0.21');
    await pc('/api/join', { code: JOIN });
    await pc('/api/signin', { personId: ana, pin: '864209', newPin: '502718' });
    expect((await pc(`/api/quests/${q.id}/tasks/${task.id}/claim`, {})).status).toBe(200);

    await event({ event: 'push', branch: task.branch, commits: 1, login: 'ana-bc4h' });
    await event({ event: 'push', branch: task.branch, commits: 2, login: 'bo-codes' });
    const [bo, own] = (await m(`/api/quests/${q.id}`)).body.events;
    expect(bo).toMatchObject({ login: 'bo-codes', coderName: 'Ana', coderLogin: 'ana-bc4h' });
    expect(wrongAccount(bo)).toBe(true);
    expect(wrongAccount(own)).toBe(false);

    // Clearing it stops the comparison.
    expect((await m(`/api/admin/roster/${ana}`, { githubLogin: '' }, 'PATCH')).body.person.githubLogin).toBeNull();
  });

  it('the side quest check passes only after a mentor approves it for the team', async () => {
    const m = device('10.2.0.10');
    await m('/api/join', { code: JOIN });
    await m('/api/mentor', { pin: PIN });
    const rae = (await m('/api/admin/roster', { name: 'Rae' })).body.person.id;
    await m('/api/admin/starting-pin', { pin: '864209' }, 'PUT');
    const pc = device('10.2.0.20');
    await pc('/api/join', { code: JOIN });
    await pc('/api/signin', { personId: rae, pin: '864209', newPin: '271828' });
    const side = (await pc('/api/quests', { kind: 'self', robotId: 'orange', title: 'LED colors', problem: 'Lights could show the ball count.', doneWhen: 'Green at 3 balls.' })).body;
    expect(side.branch).toBe('bots/orange/self/led-colors');

    const ask = { repo: REPO, branch: side.branch, base: 'bots/orange/main' };
    expect((await github('/api/ingest/side-quest', ask)).body).toMatchObject({ applies: true, allowed: false });
    expect((await github('/api/ingest/side-quest', { ...ask, branch: 'bots/orange/self/unknown' })).body).toMatchObject({ applies: true, allowed: false });
    expect((await github('/api/ingest/side-quest', { ...ask, branch: 'bots/orange/task/x-y' })).body).toMatchObject({ applies: false, allowed: true });

    await pc(`/api/quests/${side.id}/propose`, {});
    await m(`/api/admin/quests/${side.id}/review`, { decision: 'approve' });
    expect((await github('/api/ingest/side-quest', ask)).body).toMatchObject({ applies: true, allowed: true });
  });
});
