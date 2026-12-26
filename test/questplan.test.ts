// Students start their own tasks, coders fix their task's files, and "Plan with Garrett" (docs/quest.md).
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { app, type Env } from '../src/worker/index';
import { mayAddTask, mayEditTask } from '../src/shared/quest';
import { codeFiles, parsePlan, planPrompt, suggestionDetails } from '../src/shared/questplan';
import { repoFiles } from '../src/worker/questplan';

const mentor = { mentor: true, personId: null };
const sam = { mentor: false, personId: 7 };
const nobody = { mentor: false, personId: null };
const open = { kind: 'team' as const, status: 'open' as const, ownerId: null };
const INTAKE = 'TeamCode/src/main/java/org/firstinspires/ftc/teamcode/mechanisms/Intake.java';

describe('who may add and change tasks', () => {
  it('lets any student on an open team quest add a task, which is theirs', () => {
    expect(mayAddTask(mentor, open)).toEqual({ ok: true });
    expect(mayAddTask(sam, open)).toEqual({ ok: true, selfClaim: true });
    expect(mayAddTask(nobody, open)).toMatchObject({ ok: false, status: 401 });
    expect(mayAddTask(sam, { ...open, status: 'proposed' })).toMatchObject({ ok: false, status: 409 });
    expect(mayAddTask(sam, { kind: 'self', status: 'self', ownerId: 7 })).toEqual({ ok: true });
    expect(mayAddTask(sam, { kind: 'self', status: 'self', ownerId: 8 })).toMatchObject({ ok: false, status: 403 });
  });

  it('lets a task’s coder change its words and files, but not mark it done', () => {
    const mine = { coderId: 7 };
    expect(mayEditTask(sam, open, mine, { status: undefined })).toEqual({ ok: true });
    expect(mayEditTask(sam, open, mine, { status: 'done' })).toMatchObject({ ok: false, status: 403 });
    expect(mayEditTask(sam, open, { coderId: 8 }, {})).toMatchObject({ ok: false, status: 403 });
    expect(mayEditTask(mentor, open, { coderId: 8 }, { status: 'done' })).toEqual({ ok: true });
  });
});

describe('Garrett’s plan', () => {
  it('shows the model only the team’s code files', () => {
    expect(codeFiles([INTAKE, 'README.md', 'TeamCode/build/x/Gen.java', 'lab/TeamCode/src/A.java', 'FtcRobotController/src/B.java'])).toEqual([INTAKE]);
  });

  it('asks in plain words for a mentor who may not code, with the quest and file names', () => {
    const p = planPrompt({ robotName: 'Orange', title: 'Intake wheels', problem: 'Pieces bounce off.', plan: null, doneWhen: 'Picks up 9 of 10.', existingTasks: [], files: [INTAKE] });
    expect(p.system).toMatch(/NO coding experience/);
    expect(p.system).toMatch(/only guesses/);
    expect(p.user).toContain('Pieces bounce off.');
    expect(p.user).toContain(INTAKE);
    expect(p.user).toContain('It has no tasks yet.');
  });

  it('keeps only real repo files, and reads JSON wrapped in other text', () => {
    const answer = `Here you go:\n\`\`\`json\n${JSON.stringify({
      tasks: [
        { title: 'Spin the intake', why: 'So it grabs pieces.', steps: ['Find the intake motor'], files: [INTAKE, 'Made/Up.java'], check: 'The wheels spin inward.', ask: ['Which way should it spin?'] },
        { nope: true },
      ],
      mentorTips: 'Watch the robot, not the code.',
    })}\n\`\`\``;
    const plan = parsePlan(answer, [INTAKE]);
    expect(plan?.tasks).toHaveLength(1);
    expect(plan?.tasks[0]).toMatchObject({ title: 'Spin the intake', files: [INTAKE] });
    expect(plan?.mentorTips).toBe('Watch the robot, not the code.');
    expect(parsePlan('no json here', [INTAKE])).toBeNull();
    expect(parsePlan('{"tasks":[]}', [INTAKE])).toBeNull();
    expect(suggestionDetails(plan!.tasks[0])).toContain('How we’ll check it: The wheels spin inward.');
  });

  it('reads the file list from GitHub, and plans without it when GitHub does not answer', async () => {
    const ok = (async () => new Response(JSON.stringify({ tree: [{ path: INTAKE, type: 'blob' }, { path: 'TeamCode', type: 'tree' }] }))) as unknown as typeof fetch;
    expect(await repoFiles('o/r', 'bots/orange/main', ok)).toEqual([INTAKE]);
    const down = (async () => new Response('rate limited', { status: 403 })) as unknown as typeof fetch;
    expect(await repoFiles('o/r', 'bots/orange/main', down)).toEqual([]);
  });
});

// ---------------------------------------------------------------- the routes

const JOIN = 'Leaf-Hive-17';
const PIN = '5521';
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;
let sent = '';

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  const answer = JSON.stringify({ tasks: [{ title: 'Spin the intake', steps: ['Find the motor'], files: [INTAKE], check: 'Wheels spin inward.', ask: ['Which way?'] }] });
  const AI = { run: async (_m: string, input: { messages: { content: string }[] }) => ((sent = input.messages[1].content), { response: answer }) } as unknown as Ai;
  env = { ...proxy.env, AI, JOIN_CODE: JOIN, MENTOR_PIN: PIN, INGEST_TOKEN: 'k'.repeat(32) };
  for (const f of readdirSync('migrations').sort()) {
    const sql = readFileSync(`migrations/${f}`, 'utf8').replace(/--.*$/gm, '');
    await env.DB.batch(sql.split(';').map((s) => s.trim()).filter(Boolean).map((s) => env.DB.prepare(s)));
  }
}, 30_000);
afterAll(() => proxy?.dispose());
afterEach(() => vi.unstubAllGlobals());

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

describe('quest tasks without waiting on a mentor', () => {
  it('a student adds their own task, fixes its files later, and a mentor still marks it done', async () => {
    const m = device('10.2.0.9');
    await m('/api/join', { body: { code: JOIN } });
    await m('/api/mentor', { body: { pin: PIN } });
    await m('/api/admin/starting-pin', { method: 'PUT', body: { pin: '864209' } });
    const first = device('10.2.0.99');
    await first('/api/join', { body: { code: JOIN } });
    const people: Record<string, { id: number; pin: string }> = {};
    for (const name of ['Ivy', 'Jo']) {
      const id = (await m('/api/admin/roster', { body: { name } })).body.person.id as number;
      people[name] = { id, pin: String(271828 + id) };
      await first('/api/signin', { body: { personId: id, pin: '864209', newPin: people[name].pin } });
    }
    const pc = device('10.2.0.20');
    await pc('/api/join', { body: { code: JOIN } });
    const sitDown = (name: string) => pc('/api/signin', { body: { personId: people[name].id, pin: people[name].pin } });

    const q = (await m('/api/quests', { body: { robotId: 'orange', title: 'Intake wheels', problem: 'Pieces bounce off the intake.', doneWhen: 'It picks up 9 of 10 pieces.' } })).body.id;

    await sitDown('Ivy');
    const mine = await pc(`/api/quests/${q}/tasks`, { body: { title: 'Find the intake motor' } });
    expect(mine.status).toBe(201);
    expect(mine.body).toMatchObject({ claimed: true, branch: 'bots/orange/task/intake-wheels-find-the-intake-motor' });
    let task = (await pc(`/api/quests/${q}`)).body.tasks[0];
    expect(task).toMatchObject({ coderName: 'Ivy', status: 'claimed', files: [] });

    expect((await pc(`/api/quests/${q}/tasks/${task.id}`, { method: 'PATCH', body: { files: [INTAKE] } })).status).toBe(200);
    expect((await pc(`/api/quests/${q}/tasks/${task.id}`, { method: 'PATCH', body: { status: 'done' } })).status).toBe(403);

    await sitDown('Jo');
    expect((await pc(`/api/quests/${q}/tasks/${task.id}`, { method: 'PATCH', body: { files: [] } })).status).toBe(403);

    expect((await m(`/api/quests/${q}/tasks/${task.id}`, { method: 'PATCH', body: { status: 'done' } })).status).toBe(200);
    task = (await m(`/api/quests/${q}`)).body.tasks[0];
    expect(task).toMatchObject({ files: [INTAKE], status: 'done' });
  });

  it('Garrett suggests tasks from the quest and the repo’s file names, and saves nothing', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ tree: [{ path: INTAKE, type: 'blob' }] })));
    const m = device('10.2.0.10');
    await m('/api/join', { body: { code: JOIN } });
    await m('/api/mentor', { body: { pin: PIN } });
    const q = (await m('/api/quests', { body: { robotId: 'orange', title: 'Intake jam fix', problem: 'Pieces jam in the intake.', doneWhen: 'No jams in 10 tries.' } })).body.id;
    const plan = await m(`/api/quests/${q}/plan`, { body: {} });
    expect(plan.status).toBe(200);
    expect(plan.body.tasks[0]).toMatchObject({ title: 'Spin the intake', files: [INTAKE] });
    expect(sent).toContain('Pieces jam in the intake.');
    expect(sent).toContain(INTAKE);
    expect((await m(`/api/quests/${q}`)).body.tasks).toEqual([]);
  });

  it('tells the GitHub Action which quest branches to make, with its token only', async () => {
    const ask = (auth?: string) => app.request('/api/ingest/quest-branches', { headers: auth ? { authorization: auth } : {} }, env);
    expect((await ask()).status).toBe(401);
    const res = await ask(`Bearer ${'k'.repeat(32)}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { branches: { branch: string; base: string }[] };
    expect(body.branches).toContainEqual({ branch: 'bots/orange/quest/intake-wheels', base: 'bots/orange/main' });
  });
});
