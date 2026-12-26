/**
 * ShopTalk Quest: the rules (src/shared/quest.ts), then the routes against a local in-memory D1 with all migrations.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { app, type Env } from '../src/worker/index';
import {
  createAs,
  mayClaim,
  mayEdit,
  mayJoin,
  mayMergeToTeam,
  mayPropose,
  overlaps,
  questBranch,
  review,
  slugify,
  taskBranch,
  uniqueSlug,
} from '../src/shared/quest';

const mentor = { mentor: true, personId: null };
const sam = { mentor: false, personId: 7 };
const ana = { mentor: false, personId: 8 };
const nobody = { mentor: false, personId: null };

describe('branch names', () => {
  it('makes a short, safe word from a title', () => {
    expect(slugify('Turret aims at the CELL!')).toBe('turret-aims-at-the-cell');
    expect(slugify('  Über   Café — fast  ')).toBe('uber-cafe-fast');
    expect(slugify('!!!')).toBe('quest');
    expect(slugify('a really long challenge title that keeps going and going')).toBe('a-really-long-challenge-title-that-keeps');
  });
  it('never repeats a slug on one robot', () => {
    expect(uniqueSlug('turret', new Set())).toBe('turret');
    expect(uniqueSlug('turret', new Set(['turret', 'turret-2']))).toBe('turret-3');
  });
  it('puts quests, tasks and side quests in separate folders, each robot under its own branch folder', () => {
    expect(questBranch({ id: 'green' }, { kind: 'team', slug: 'turret' })).toBe('bots/green/quest/turret');
    expect(taskBranch({ id: 'green' }, 'turret', 'aim-math')).toBe('bots/green/task/turret-aim-math');
    expect(questBranch({ id: 'orange' }, { kind: 'self', slug: 'led-colors' })).toBe('bots/orange/self/led-colors');
    expect(questBranch({ id: 'mentors-green', branchRoot: 'bots/mentors/green' }, { kind: 'team', slug: 'turret' })).toBe('bots/mentors/green/quest/turret');
    // Another team's layout, from their config.
    expect(questBranch({ id: 'blue' }, { kind: 'team', slug: 'arm' }, 'robots/{robot}')).toBe('robots/blue/quest/arm');
  });
});

describe('who may do what', () => {
  const selfQ = { kind: 'self' as const, status: 'self' as const, ownerId: 7 };
  const openQ = { kind: 'team' as const, status: 'open' as const, ownerId: null };
  const proposedQ = { kind: 'team' as const, status: 'proposed' as const, ownerId: 7 };

  it('mentors post open team challenges; students propose them or start side quests', () => {
    expect(createAs(mentor, 'team')).toEqual({ ok: true, status: 'open' });
    expect(createAs(sam, 'team')).toEqual({ ok: true, status: 'proposed' });
    expect(createAs(sam, 'self')).toEqual({ ok: true, status: 'self' });
    expect(createAs(nobody, 'self')).toMatchObject({ ok: false, status: 401 });
  });
  it('the author edits their own until a mentor opens it', () => {
    expect(mayEdit(sam, selfQ).ok).toBe(true);
    expect(mayEdit(ana, selfQ)).toMatchObject({ status: 403 });
    expect(mayEdit(sam, { ...proposedQ, status: 'open' })).toMatchObject({ status: 409 });
    expect(mayEdit(mentor, openQ).ok).toBe(true);
  });
  it('approving brings a side quest to the team; declining leaves it the author’s', () => {
    expect(mayPropose(sam, selfQ).ok).toBe(true);
    expect(review({ ...selfQ, status: 'proposed' }, 'approve')).toEqual({ ok: true, kind: 'team', status: 'open' });
    expect(review({ ...selfQ, status: 'proposed' }, 'decline')).toEqual({ ok: true, kind: 'self', status: 'self' });
    expect(review(proposedQ, 'decline')).toEqual({ ok: true, kind: 'team', status: 'declined' });
    expect(review(openQ, 'approve')).toMatchObject({ ok: false, status: 409 });
  });
  it('only team quests a mentor opened may be merged into team branches', () => {
    expect(mayMergeToTeam(selfQ)).toBe(false);
    expect(mayMergeToTeam({ ...selfQ, status: 'proposed' })).toBe(false);
    expect(mayMergeToTeam(proposedQ)).toBe(false);
    expect(mayMergeToTeam(openQ)).toBe(true);
    expect(mayMergeToTeam({ ...openQ, status: 'done' })).toBe(true);
  });
  it('anyone signed in joins an open team quest; a side quest is its author’s alone', () => {
    expect(mayJoin(ana, openQ).ok).toBe(true);
    expect(mayJoin(ana, proposedQ)).toMatchObject({ status: 409 });
    expect(mayJoin(ana, selfQ)).toMatchObject({ status: 403 });
    expect(mayJoin(nobody, openQ)).toMatchObject({ status: 401 });
  });
  it('one coder per task', () => {
    expect(mayClaim(ana, openQ, { coderId: null, status: 'open' }).ok).toBe(true);
    expect(mayClaim(ana, openQ, { coderId: 7, status: 'claimed' })).toMatchObject({ status: 409 });
    expect(mayClaim(sam, openQ, { coderId: 7, status: 'claimed' }).ok).toBe(true);
    expect(mayClaim(ana, openQ, { coderId: null, status: 'done' })).toMatchObject({ status: 409 });
  });
});

describe('trampling', () => {
  it('finds files two unfinished tasks both expect to change', () => {
    const turret = 'TeamCode/.../Turret.java';
    const found = overlaps([
      { taskId: 1, questId: 1, title: 'aim math', files: [turret, 'TeamCode/.../Camera.java'], status: 'claimed' },
      { taskId: 2, questId: 1, title: 'limits', files: [turret], status: 'open' },
      { taskId: 3, questId: 2, title: 'old', files: ['TeamCode/.../Camera.java'], status: 'done' },
    ]);
    expect(found).toEqual([{ file: turret, tasks: [{ taskId: 1, questId: 1, title: 'aim math' }, { taskId: 2, questId: 1, title: 'limits' }] }]);
  });
});

// ---------------------------------------------------------------- the routes

const JOIN = 'Carrot-Hive-42';
const PIN = '7319';
const STARTING = '864209';
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  env = { ...proxy.env, JOIN_CODE: JOIN, MENTOR_PIN: PIN, INGEST_TOKEN: 'x'.repeat(32) };
  for (const f of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${f}`, 'utf8').replace(/--.*$/gm, '');
    await env.DB.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)));
  }
}, 30_000);
afterAll(() => proxy?.dispose());

function device(ip: string) {
  let cookie = '';
  return async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const res = await app.request(
      path,
      {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      },
      env,
    );
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
}

/** A mentor's phone, and a shared dev computer where two students take turns at the keyboard. Made once: names are unique. */
let made: ReturnType<typeof makeTeam> | undefined;
const setUp = () => (made ??= makeTeam());
async function makeTeam() {
  const m = device('10.1.0.9');
  await m('/api/join', { body: { code: JOIN } });
  await m('/api/mentor', { body: { pin: PIN } });
  await m('/api/admin/starting-pin', { method: 'PUT', body: { pin: STARTING } });
  // Each student signs in once with the starting PIN and chooses their own (on another computer).
  const first = device('10.1.0.99');
  await first('/api/join', { body: { code: JOIN } });
  const people: Record<string, { id: number; pin: string }> = {};
  for (const name of ['Rae', 'Theo']) {
    const added = await m('/api/admin/roster', { body: { name } });
    const id = added.body.person.id as number;
    people[name] = { id, pin: String(271828 + id) };
    await first('/api/signin', { body: { personId: id, pin: STARTING, newPin: people[name].pin } });
  }
  const pc = device('10.1.0.20');
  await pc('/api/join', { body: { code: JOIN } });
  const sitDown = (name: string) => pc('/api/signin', { body: { personId: people[name].id, pin: people[name].pin } });
  return { m, pc, people, sitDown };
}

describe('quest routes', () => {
  it('says who is at the keyboard, with a PIN that opens no mentor areas', async () => {
    const { pc, people, sitDown } = await setUp();
    expect((await pc('/api/me')).body.person).toBeNull();
    expect((await sitDown('Rae')).status).toBe(200);
    expect((await pc('/api/me')).body).toMatchObject({ role: 'member', areas: [], person: { id: people.Rae.id, name: 'Rae' } });
    await sitDown('Theo');
    expect((await pc('/api/me')).body.person).toMatchObject({ name: 'Theo' });
    expect((await pc('/api/admin/roster')).status).toBe(403);
  });

  it('a mentor posts a challenge, splits it, and two students claim tasks on their own branches', async () => {
    const { m, pc, people, sitDown } = await setUp();
    const posted = await m('/api/quests', {
      body: { robotId: 'green', title: 'Turret aims from the camera', problem: 'The turret aims at the map CELL, not the one the camera sees.', doneWhen: 'In the sim the turret stays within 2 degrees while driving.' },
    });
    expect(posted.status).toBe(201);
    expect(posted.body).toMatchObject({ status: 'open', branch: 'bots/green/quest/turret-aims-from-the-camera' });
    const q = posted.body.id;
    const turret = 'TeamCode/src/main/java/org/firstinspires/ftc/teamcode/mechanisms/Turret.java';
    const aim = await m(`/api/quests/${q}/tasks`, { body: { title: 'Aim math', files: [turret] } });
    const lim = await m(`/api/quests/${q}/tasks`, { body: { title: 'Soft limits', files: [turret] } });
    expect(aim.body.branch).toBe('bots/green/task/turret-aims-from-the-camera-aim-math');

    await sitDown('Rae');
    expect((await pc(`/api/quests/${q}/tasks/${aim.body.id}/claim`, { body: {} })).body.branch).toBe(aim.body.branch);
    await sitDown('Theo');
    expect((await pc(`/api/quests/${q}/tasks/${aim.body.id}/claim`, { body: {} })).status).toBe(409);
    expect((await pc(`/api/quests/${q}/tasks/${lim.body.id}/claim`, { body: {} })).status).toBe(200);
    await pc(`/api/quests/${q}/members`, { body: { role: 'tester' } });

    const detail = (await pc(`/api/quests/${q}`)).body;
    expect(detail.tasks.map((t: any) => [t.title, t.coderName, t.status])).toEqual([
      ['Aim math', 'Rae', 'claimed'],
      ['Soft limits', 'Theo', 'claimed'],
    ]);
    expect(detail.overlaps).toEqual([{ file: turret, tasks: expect.arrayContaining([expect.objectContaining({ title: 'Aim math' })]) }]);
    expect(detail.quest.members.map((x: any) => `${x.name}:${x.role}`).sort()).toEqual(['Rae:coder', 'Theo:coder', 'Theo:tester']);
    expect(detail.branches).toEqual({ base: 'bots/green/main', quest: 'bots/green/quest/turret-aims-from-the-camera' });

    // Stepping back as coder lets the task go.
    await pc(`/api/quests/${q}/members/coder`, { method: 'DELETE' });
    expect((await pc(`/api/quests/${q}`)).body.tasks[1]).toMatchObject({ coderId: null, status: 'open' });
    expect(people.Theo.id).toBeGreaterThan(0);
  });

  it('a side quest is private, stays off team branches, and joins the team only after a mentor approves', async () => {
    const { m, pc, sitDown } = await setUp();
    await sitDown('Rae');
    const made = await pc('/api/quests', {
      body: { kind: 'self', robotId: 'orange', title: 'Blinkin shows how many pollen', problem: 'Drivers can’t see how many pollen we hold.', doneWhen: 'The LEDs change colour with the count in the sim.' },
    });
    expect(made.body).toMatchObject({ status: 'self', branch: 'bots/orange/self/blinkin-shows-how-many-pollen' });
    const q = made.body.id;
    expect((await pc(`/api/quests/${q}`)).body.quest.mayMergeToTeam).toBe(false);

    await sitDown('Theo');
    expect((await pc(`/api/quests/${q}`)).status).toBe(404);
    expect((await pc('/api/quests?robot=orange')).body.quests.some((x: any) => x.id === q)).toBe(false);

    await sitDown('Rae');
    expect((await pc(`/api/quests/${q}/propose`, { body: {} })).body.status).toBe('proposed');
    expect((await pc(`/api/admin/quests/${q}/review`, { body: { decision: 'approve' } })).status).toBe(403);
    expect((await m(`/api/admin/quests/${q}/review`, { body: { decision: 'approve', note: 'Great idea, bring it in.' } })).body).toEqual({ ok: true, kind: 'team', status: 'open' });
    const detail = (await pc(`/api/quests/${q}`)).body;
    expect(detail.quest).toMatchObject({ kind: 'team', status: 'open', mayMergeToTeam: true, reviewNote: 'Great idea, bring it in.' });
    expect(detail.branches.quest).toBe('bots/orange/quest/blinkin-shows-how-many-pollen');

    await sitDown('Theo');
    expect((await pc(`/api/quests/${q}/members`, { body: { role: 'media' } })).status).toBe(200);
  });

  it('a student’s team challenge waits for a mentor, who can decline it with a note', async () => {
    const { m, pc, sitDown } = await setUp();
    await sitDown('Theo');
    const made = await pc('/api/quests', { body: { robotId: 'orange', title: 'Slow mode on the triggers', problem: 'Lining up is hard at full speed.', doneWhen: 'Holding a trigger halves the speed.' } });
    expect(made.body.status).toBe('proposed');
    expect((await pc(`/api/quests/${made.body.id}/members`, { body: { role: 'coder' } })).status).toBe(409);
    await m(`/api/admin/quests/${made.body.id}/review`, { body: { decision: 'decline', note: 'Merge this into the drive quest instead.' } });
    expect((await pc(`/api/quests/${made.body.id}`)).body.quest).toMatchObject({ status: 'declined', reviewNote: 'Merge this into the drive quest instead.' });
    expect((await pc(`/api/quests/${made.body.id}`, { method: 'PATCH', body: { doneWhen: 'Holding the left trigger halves the speed.' } })).status).toBe(200);
    expect((await pc(`/api/quests/${made.body.id}/propose`, { body: {} })).body.status).toBe('proposed');
  });

  it('tells a computer with no one signed in which quest and task a git branch belongs to', async () => {
    const { m } = await setUp();
    const q = (await m('/api/quests', { body: { robotId: 'green', title: 'Shooter spins up', problem: 'The shooter is slow to reach speed.', doneWhen: 'Ready in under 1 s.' } })).body;
    const task = (await m(`/api/quests/${q.id}/tasks`, { body: { title: 'Velocity PID', files: ['TeamCode/Shooter.java'] } })).body;
    const cli = device('10.1.0.30');
    await cli('/api/join', { body: { code: JOIN } });
    const find = async (branch: string) => (await cli(`/api/quests/for-branch?branch=${encodeURIComponent(branch)}`)).body;

    expect(await find(task.branch)).toMatchObject({ match: 'task', quest: { id: q.id, doneWhen: 'Ready in under 1 s.' }, task: { title: 'Velocity PID', files: ['TeamCode/Shooter.java'] }, branches: { base: 'bots/green/main' } });
    expect(await find(q.branch)).toMatchObject({ match: 'quest', task: null, quest: { id: q.id } });
    const base = await find('bots/green/main');
    expect(base).toMatchObject({ match: 'base', robot: 'green' });
    expect(base.quests.find((x: any) => x.id === q.id).tasks[0].branch).toBe(task.branch);
    expect(await find('bots/green/task/shooter-spins-up-nope')).toEqual({ ok: true, match: null });
    expect((await cli('/api/quests/for-branch')).status).toBe(400);
  });

  it('needs a PIN at the keyboard, and keeps students off mentor bots', async () => {
    const { pc, sitDown } = await setUp();
    await pc('/api/mentor', { method: 'DELETE' });
    const body = { robotId: 'orange', title: 'Anything', problem: 'p', doneWhen: 'd' };
    expect((await pc('/api/quests', { body })).status).toBe(401);
    await sitDown('Rae');
    expect((await pc('/api/quests', { body: { ...body, robotId: 'mentors-green' } })).status).toBe(403);
    expect((await pc('/api/quests', { body: { ...body, title: '' } })).status).toBe(400);
  });
});
