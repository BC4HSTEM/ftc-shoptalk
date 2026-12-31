/**
 * ShopTalk Quest routes (docs/quest.md). The rules are in src/shared/quest.ts; this file reads and writes D1.
 *
 * Every route needs a joined phone or computer (the /api/* middleware in index.ts). Students act as the person whose
 * PIN is on ("who's at the keyboard"); mentors act with the mentor PIN.
 */
import type { Team } from './teams';
import type { Context, Hono } from 'hono';
import type { Who } from './auth';
import { issues } from '../shared/roster';
import { isMentorBot, resolveRobotId, type RobotRef } from '../shared/robots';
import {
  createAs,
  type Actor,
  MemberSchema,
  MentorQuestPatchSchema,
  mayAddTask,
  mayClaim,
  mayEdit,
  mayEditTask,
  mayJoin,
  mayMergeToTeam,
  mayPropose,
  mayRelease,
  NewQuestSchema,
  NewSeriesSchema,
  NewTaskSchema,
  overlaps,
  type QuestFacts,
  type QuestKind,
  questBase,
  questBranch,
  type QuestStatus,
  QuestPatchSchema,
  review,
  ReviewSchema,
  slugify,
  TaskPatchSchema,
  taskBranch,
  type TaskStatus,
  uniqueSlug,
} from '../shared/quest';
import { questEvents } from './questEvents';
import type { Planner } from './questplan';

type AppEnv = { Bindings: { DB: D1Database }; Variables: { who: Who; team: Team } };
type C = Context<AppEnv>;
type Status = 400 | 401 | 403 | 404 | 409;

const fail = (c: C, status: Status, error: string) => c.json({ ok: false, error }, status);
const invalid = (c: C, e: Parameters<typeof issues>[0]) => c.json({ ok: false, errors: issues(e) }, 400);
const actorOf = (c: C): Actor => {
  const who = c.get('who');
  return { mentor: who.role === 'mentor', personId: who.person?.id ?? null };
};
async function body(c: C): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}
const now = () => new Date().toISOString();

const QUEST_COLS = `q.id, q.kind, q.status, q.robot_id AS robotId, q.title, q.slug, q.problem, q.plan, q.done_when AS doneWhen,
  q.owner_id AS ownerId, r.name AS ownerName, q.series_id AS seriesId, q.series_order AS seriesOrder, q.deadline,
  q.review_note AS reviewNote, q.approved_at AS approvedAt, q.created_at AS createdAt, q.updated_at AS updatedAt`;

type QuestRow = QuestFacts & {
  id: number;
  robotId: string;
  title: string;
  slug: string;
  problem: string;
  plan: string | null;
  doneWhen: string;
  ownerName: string | null;
  seriesId: number | null;
  seriesOrder: number | null;
  deadline: string | null;
  reviewNote: string | null;
};
type TaskRow = { id: number; questId: number; title: string; slug: string; details: string | null; files: string[]; coderId: number | null; coderName: string | null; status: TaskStatus };

const TASK_COLS = `t.id, t.quest_id AS questId, t.title, t.slug, t.details, t.files, t.coder_id AS coderId, r.name AS coderName, t.status`;
const toTask = (r: Record<string, unknown>): TaskRow => ({ ...(r as unknown as TaskRow), files: parseList(r.files) });
const parseList = (v: unknown): string[] => {
  try {
    const a = JSON.parse(String(v ?? '[]'));
    return Array.isArray(a) ? a.map(String) : [];
  } catch {
    return [];
  }
};

/** A side quest is seen only by its author and mentors: room to explore without an audience. */
const visible = (actor: Actor, q: QuestFacts) => actor.mentor || q.kind === 'team' || q.ownerId === actor.personId;

export function registerQuestRoutes(
  app: Hono<AppEnv>,
  robots: readonly (RobotRef & { name?: string; branchRoot?: string })[],
  branchTemplate?: string,
  /** "Plan with Garrett": built per request, since the AI binding lives on the request's env. */
  planner?: (c: C) => Planner,
) {
  const robotFor = (id: string) => {
    const rid = resolveRobotId(id, robots);
    return rid ? robots.find((r) => r.id === rid)! : null;
  };

  async function loadQuest(c: C, id: number): Promise<QuestRow | null> {
    const row = await c.env.DB.prepare(`SELECT ${QUEST_COLS} FROM quests q LEFT JOIN roster r ON r.id = q.owner_id WHERE q.id = ?`).bind(id).first<QuestRow>();
    return row && visible(actorOf(c), row) ? row : null;
  }
  async function loadTask(c: C, questId: number, taskId: number): Promise<TaskRow | null> {
    const row = await c.env.DB.prepare(`SELECT ${TASK_COLS} FROM quest_tasks t LEFT JOIN roster r ON r.id = t.coder_id WHERE t.id = ? AND t.quest_id = ?`)
      .bind(taskId, questId)
      .first();
    return row ? toTask(row) : null;
  }
  const notFound = (c: C) => fail(c, 404, 'No such quest (or it is someone else’s side quest).');

  /** The board: quests for one robot or all, newest first; archived ones only when asked for. */
  app.get('/api/quests', async (c) => {
    const actor = actorOf(c);
    const robot = c.req.query('robot');
    const status = c.req.query('status');
    const where: string[] = [];
    const args: unknown[] = [];
    if (robot) {
      where.push('q.robot_id = ?');
      args.push(robotFor(robot)?.id ?? robot);
    }
    if (status) {
      where.push('q.status = ?');
      args.push(status);
    } else where.push("q.status <> 'archived'");
    if (!actor.mentor) {
      where.push("(q.kind = 'team' OR q.owner_id = ?)");
      args.push(actor.personId ?? -1);
    }
    const { results } = await c.env.DB.prepare(
      `SELECT ${QUEST_COLS},
         (SELECT COUNT(*) FROM quest_tasks t WHERE t.quest_id = q.id) AS taskCount,
         (SELECT COUNT(*) FROM quest_tasks t WHERE t.quest_id = q.id AND t.status = 'done') AS tasksDone
       FROM quests q LEFT JOIN roster r ON r.id = q.owner_id
       WHERE ${where.join(' AND ')}
       ORDER BY q.series_id IS NULL, q.series_id, q.series_order, q.created_at DESC`,
    )
      .bind(...args)
      .all<QuestRow & { taskCount: number; tasksDone: number }>();
    const members = await membersOf(c, results.map((q) => q.id));
    return c.json({ ok: true, quests: results.map((q) => ({ ...q, members: members.get(q.id) ?? [] })) });
  });

  async function membersOf(c: C, ids: number[]) {
    const map = new Map<number, { personId: number; name: string; role: string }[]>();
    if (!ids.length) return map;
    const { results } = await c.env.DB.prepare(
      `SELECT m.quest_id AS questId, m.person_id AS personId, r.name, m.role FROM quest_members m JOIN roster r ON r.id = m.person_id
       WHERE m.quest_id IN (${ids.map(() => '?').join(',')}) ORDER BY m.joined_at`,
    )
      .bind(...ids)
      .all<{ questId: number; personId: number; name: string; role: string }>();
    for (const { questId, ...m } of results) map.set(questId, [...(map.get(questId) ?? []), m]);
    return map;
  }

  /**
   * Which quest a git branch belongs to, for `./gradlew quest` on a student's computer. Answers with the quest page's
   * payload plus `task` when the branch is a task branch. A side quest is shown here to anyone who already has its
   * exact branch name (the branch is in the repository anyway). On a robot's main branch it lists the open quests and
   * their task branches instead, so the checker can say where to go.
   */
  app.get('/api/quests/for-branch', async (c) => {
    const branch = (c.req.query('branch') ?? '').trim();
    if (!branch) return fail(c, 400, 'Say which branch: ?branch=bots/green/task/...');
    for (const robot of robots) {
      if (branch === questBase(robot, branchTemplate)) {
        const { results } = await c.env.DB.prepare(
          `SELECT ${QUEST_COLS} FROM quests q LEFT JOIN roster r ON r.id = q.owner_id WHERE q.robot_id = ? AND q.status = 'open' ORDER BY q.created_at`,
        )
          .bind(robot.id)
          .all<QuestRow>();
        const quests = [];
        for (const q of results) {
          const tasks = await tasksOf(c, q.id);
          quests.push({ id: q.id, title: q.title, branch: questBranch(robot, q, branchTemplate), tasks: tasks.map((t) => ({ ...t, branch: taskBranch(robot, q.slug, t.slug, branchTemplate) })) });
        }
        return c.json({ ok: true, match: 'base', robot: robot.id, base: branch, quests });
      }
    }
    const { results } = await c.env.DB.prepare(
      `SELECT ${QUEST_COLS} FROM quests q LEFT JOIN roster r ON r.id = q.owner_id WHERE q.status IN ('self', 'proposed', 'open', 'done')`,
    ).all<QuestRow>();
    for (const q of results) {
      const robot = robotFor(q.robotId) ?? { id: q.robotId };
      if (branch === questBranch(robot, q, branchTemplate)) return c.json({ ...(await detail(c, q)), match: 'quest', task: null });
      if (!branch.startsWith(taskBranch(robot, q.slug, '', branchTemplate))) continue;
      const task = (await tasksOf(c, q.id)).find((t) => taskBranch(robot, q.slug, t.slug, branchTemplate) === branch);
      if (task) return c.json({ ...(await detail(c, q)), match: 'task', task: { ...task, branch } });
    }
    return c.json({ ok: true, match: null });
  });

  async function tasksOf(c: C, questId: number): Promise<TaskRow[]> {
    const { results } = await c.env.DB.prepare(`SELECT ${TASK_COLS} FROM quest_tasks t LEFT JOIN roster r ON r.id = t.coder_id WHERE t.quest_id = ? ORDER BY t.id`)
      .bind(questId)
      .all();
    return results.map(toTask);
  }

  /** One quest with its tasks, people, branches, and the files its tasks share with other unfinished work on the robot. */
  app.get('/api/quests/:id', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    return c.json(await detail(c, q));
  });

  async function detail(c: C, q: QuestRow) {
    const robot = robotFor(q.robotId) ?? { id: q.robotId };
    const tasks = await tasksOf(c, q.id);
    // Unfinished tasks of every live quest on this robot, to spot two branches editing one file.
    const { results: live } = await c.env.DB.prepare(
      `SELECT t.id AS taskId, t.quest_id AS questId, t.title, t.files, t.status FROM quest_tasks t JOIN quests q ON q.id = t.quest_id
       WHERE q.robot_id = ? AND q.status IN ('self', 'proposed', 'open') AND t.status <> 'done'`,
    )
      .bind(q.robotId)
      .all<{ taskId: number; questId: number; title: string; files: string; status: TaskStatus }>();
    const shared = overlaps(live.map((t) => ({ ...t, files: parseList(t.files) }))).filter((o) => o.tasks.some((t) => t.questId === q.id));
    const members = (await membersOf(c, [q.id])).get(q.id) ?? [];
    const events = await questEvents(c.env.DB, q.id);
    return {
      ok: true as const,
      quest: { ...q, members, mayMergeToTeam: mayMergeToTeam(q) },
      branches: { base: questBase(robot, branchTemplate), quest: questBranch(robot, q, branchTemplate) },
      tasks: tasks.map((t) => ({ ...t, branch: taskBranch(robot, q.slug, t.slug, branchTemplate) })),
      overlaps: shared,
      events,
    };
  }

  /** A mentor posts a team challenge; a student proposes one, or starts a side quest. */
  app.post('/api/quests', async (c) => {
    const parsed = NewQuestSchema.safeParse(await body(c));
    if (!parsed.success) return invalid(c, parsed.error);
    const actor = actorOf(c);
    const n = parsed.data;
    const robot = robotFor(n.robotId);
    if (!robot) return fail(c, 400, `No robot "${n.robotId}" in the team config.`);
    if (isMentorBot(robot) && !actor.mentor) return fail(c, 403, 'Mentor bots are for mentors. Pick one of the team’s robots.');
    const as = createAs(actor, n.kind);
    if (!as.ok) return fail(c, as.status, as.error);
    const ownerId = actor.mentor ? null : actor.personId;

    const { results: taken } = await c.env.DB.prepare('SELECT slug FROM quests WHERE robot_id = ?').bind(robot.id).all<{ slug: string }>();
    const slug = uniqueSlug(slugify(n.title), new Set(taken.map((t) => t.slug)));
    const row = await c.env.DB.prepare(
      `INSERT INTO quests (kind, status, robot_id, title, slug, problem, plan, done_when, owner_id, approved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
      .bind(n.kind, as.status, robot.id, n.title, slug, n.problem, n.plan ?? null, n.doneWhen, ownerId, as.status === 'open' ? now() : null)
      .first<{ id: number }>();
    // The author of a side quest is its coder from the start.
    if (n.kind === 'self' && ownerId != null) {
      await c.env.DB.prepare("INSERT INTO quest_members (quest_id, person_id, role) VALUES (?, ?, 'coder')").bind(row!.id, ownerId).run();
    }
    return c.json({ ok: true, id: row!.id, slug, status: as.status, branch: questBranch(robot, { kind: n.kind, slug }, branchTemplate) }, 201);
  });

  /** Change the words (title, problem, plan, done when). The branch word stays, so branches already made still match. */
  app.patch('/api/quests/:id', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const may = mayEdit(actorOf(c), q);
    if (!may.ok) return fail(c, may.status, may.error);
    const parsed = QuestPatchSchema.safeParse(await body(c));
    if (!parsed.success) return invalid(c, parsed.error);
    const p = parsed.data;
    await c.env.DB.prepare(
      `UPDATE quests SET title = COALESCE(?, title), problem = COALESCE(?, problem), plan = COALESCE(?, plan),
         done_when = COALESCE(?, done_when), updated_at = ? WHERE id = ?`,
    )
      .bind(p.title ?? null, p.problem ?? null, p.plan ?? null, p.doneWhen ?? null, now(), q.id)
      .run();
    return c.json({ ok: true });
  });

  /** The author asks a mentor to approve: a side quest joining the team, or an edited declined challenge. */
  app.post('/api/quests/:id/propose', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const may = mayPropose(actorOf(c), q);
    if (!may.ok) return fail(c, may.status, may.error);
    await c.env.DB.prepare("UPDATE quests SET status = 'proposed', updated_at = ? WHERE id = ?").bind(now(), q.id).run();
    return c.json({ ok: true, status: 'proposed' });
  });

  /** Accept a quest in a role. */
  app.post('/api/quests/:id/members', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const actor = actorOf(c);
    const may = mayJoin(actor, q);
    if (!may.ok) return fail(c, may.status, may.error);
    const parsed = MemberSchema.safeParse(await body(c));
    if (!parsed.success) return invalid(c, parsed.error);
    await c.env.DB.prepare('INSERT OR IGNORE INTO quest_members (quest_id, person_id, role) VALUES (?, ?, ?)').bind(q.id, actor.personId, parsed.data.role).run();
    return c.json({ ok: true });
  });
  /** Step back from a role. A coder's claimed tasks go back to open. */
  app.delete('/api/quests/:id/members/:role', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const actor = actorOf(c);
    if (actor.personId == null) return fail(c, 401, 'Sign in with your own PIN first.');
    const role = c.req.param('role');
    const steps = [c.env.DB.prepare('DELETE FROM quest_members WHERE quest_id = ? AND person_id = ? AND role = ?').bind(q.id, actor.personId, role)];
    if (role === 'coder') {
      steps.push(
        c.env.DB.prepare("UPDATE quest_tasks SET coder_id = NULL, status = 'open', updated_at = ? WHERE quest_id = ? AND coder_id = ? AND status = 'claimed'").bind(
          now(),
          q.id,
          actor.personId,
        ),
      );
    }
    await c.env.DB.batch(steps);
    return c.json({ ok: true });
  });

  /** Split a quest into tasks (mentors; or the author of a side quest). */
  app.post('/api/quests/:id/tasks', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const actor = actorOf(c);
    const may = mayAddTask(actor, q);
    if (!may.ok) return fail(c, may.status, may.error);
    const parsed = NewTaskSchema.safeParse(await body(c));
    if (!parsed.success) return invalid(c, parsed.error);
    const t = parsed.data;
    const { results: taken } = await c.env.DB.prepare('SELECT slug FROM quest_tasks WHERE quest_id = ?').bind(q.id).all<{ slug: string }>();
    const slug = uniqueSlug(slugify(t.title, 30), new Set(taken.map((x) => x.slug)));
    // A student's own task is theirs at once: they add it because they are about to start it.
    const coder = may.selfClaim ? actor.personId : null;
    const row = await c.env.DB.prepare('INSERT INTO quest_tasks (quest_id, title, slug, details, files, coder_id, status) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(q.id, t.title, slug, t.details ?? null, JSON.stringify([...new Set(t.files)]), coder, coder ? 'claimed' : 'open')
      .first<{ id: number }>();
    if (coder) {
      await c.env.DB.prepare("INSERT OR IGNORE INTO quest_members (quest_id, person_id, role) VALUES (?, ?, 'coder')").bind(q.id, coder).run();
    }
    const robot = robotFor(q.robotId) ?? { id: q.robotId };
    return c.json({ ok: true, id: row!.id, slug, claimed: Boolean(coder), branch: taskBranch(robot, q.slug, slug, branchTemplate) }, 201);
  });

  /**
   * Suggested tasks from Garrett, for a mentor (who may not code) or a student to add with one tap. Nothing is saved:
   * the suggestions come back to the page, and adding one is an ordinary POST /tasks.
   */
  app.post('/api/quests/:id/plan', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const may = mayAddTask(actorOf(c), q);
    if (!may.ok) return fail(c, may.status, may.error);
    if (!planner) return fail(c, 409, 'Garrett is not set up for this team.');
    const robot = robotFor(q.robotId) ?? { id: q.robotId };
    const { results } = await c.env.DB.prepare('SELECT title FROM quest_tasks WHERE quest_id = ? ORDER BY id').bind(q.id).all<{ title: string }>();
    const plan = await planner(c)(
      {
        robotName: ('name' in robot && robot.name) || q.robotId,
        title: q.title,
        problem: q.problem,
        plan: q.plan,
        doneWhen: q.doneWhen,
        existingTasks: results.map((r) => r.title),
      },
      questBase(robot, branchTemplate),
    );
    if ('error' in plan) return fail(c, 409, plan.error);
    return c.json({ ok: true, ...plan });
  });

  app.patch('/api/quests/:id/tasks/:taskId', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const task = await loadTask(c, q.id, Number(c.req.param('taskId')));
    if (!task) return fail(c, 404, 'No such task on this quest.');
    const parsed = TaskPatchSchema.safeParse(await body(c));
    if (!parsed.success) return invalid(c, parsed.error);
    const p = parsed.data;
    const may = mayEditTask(actorOf(c), q, task, p);
    if (!may.ok) return fail(c, may.status, may.error);
    await c.env.DB.prepare(
      `UPDATE quest_tasks SET title = COALESCE(?, title), details = COALESCE(?, details), files = COALESCE(?, files),
         status = COALESCE(?, status), updated_at = ? WHERE id = ?`,
    )
      .bind(p.title ?? null, p.details ?? null, p.files ? JSON.stringify([...new Set(p.files)]) : null, p.status ?? null, now(), task.id)
      .run();
    return c.json({ ok: true });
  });

  /** Claim a task to code it. Joins the quest as a coder too. */
  app.post('/api/quests/:id/tasks/:taskId/claim', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const actor = actorOf(c);
    const task = await loadTask(c, q.id, Number(c.req.param('taskId')));
    if (!task) return fail(c, 404, 'No such task on this quest.');
    const may = mayClaim(actor, q, task);
    if (!may.ok) return fail(c, may.status, may.error);
    // The WHERE re-checks the claim, so two people tapping at once can't both get it.
    const [claimed] = await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE quest_tasks SET coder_id = ?1, status = CASE WHEN status = 'open' THEN 'claimed' ELSE status END, updated_at = ?2
         WHERE id = ?3 AND (coder_id IS NULL OR coder_id = ?1) AND status <> 'done'`,
      ).bind(actor.personId, now(), task.id),
      c.env.DB.prepare("INSERT OR IGNORE INTO quest_members (quest_id, person_id, role) VALUES (?, ?, 'coder')").bind(q.id, actor.personId),
    ]);
    if (!claimed.meta.changes) return fail(c, 409, 'Someone else claimed that task just now. Pick another.');
    const robot = robotFor(q.robotId) ?? { id: q.robotId };
    return c.json({ ok: true, branch: taskBranch(robot, q.slug, task.slug, branchTemplate), base: questBranch(robot, q, branchTemplate) });
  });
  app.delete('/api/quests/:id/tasks/:taskId/claim', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const task = await loadTask(c, q.id, Number(c.req.param('taskId')));
    if (!task) return fail(c, 404, 'No such task on this quest.');
    const may = mayRelease(actorOf(c), task);
    if (!may.ok) return fail(c, may.status, may.error);
    await c.env.DB.prepare("UPDATE quest_tasks SET coder_id = NULL, status = CASE WHEN status = 'claimed' THEN 'open' ELSE status END, updated_at = ? WHERE id = ?")
      .bind(now(), task.id)
      .run();
    return c.json({ ok: true });
  });

  app.get('/api/quest-series', async (c) => {
    const { results } = await c.env.DB.prepare('SELECT id, robot_id AS robotId, title FROM quest_series ORDER BY id').all();
    return c.json({ ok: true, series: results });
  });

  // ---------------------------------------------------------------- mentors (/api/admin/*: the middleware checks)

  /** Approve (it becomes an open team quest) or decline (with a note for the author). */
  app.post('/api/admin/quests/:id/review', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const parsed = ReviewSchema.safeParse(await body(c));
    if (!parsed.success) return invalid(c, parsed.error);
    const r = review(q, parsed.data.decision);
    if (!r.ok) return fail(c, r.status, r.error);
    // A side quest becoming a team quest keeps its branch word: the work moves from self/<slug> to quest/<slug>.
    await c.env.DB.prepare(
      `UPDATE quests SET kind = ?, status = ?, review_note = ?, approved_at = CASE WHEN ? = 'open' THEN ? ELSE approved_at END, updated_at = ? WHERE id = ?`,
    )
      .bind(r.kind, r.status, parsed.data.note ?? null, r.status, now(), now(), q.id)
      .run();
    return c.json({ ok: true, kind: r.kind as QuestKind, status: r.status as QuestStatus });
  });

  /** Finish, archive or reopen a quest; set its deadline or place in a series. */
  app.patch('/api/admin/quests/:id', async (c) => {
    const q = await loadQuest(c, Number(c.req.param('id')));
    if (!q) return notFound(c);
    const parsed = MentorQuestPatchSchema.safeParse(await body(c));
    if (!parsed.success) return invalid(c, parsed.error);
    const p = parsed.data;
    if (p.status && q.kind === 'self') return fail(c, 409, 'Approve a side quest first; then it can be finished or archived like any team quest.');
    if (p.status === 'open' && q.status === 'proposed') return fail(c, 409, 'Use approve for a proposed challenge, so its author sees your note.');
    const sets: string[] = [];
    const args: unknown[] = [];
    if (p.status) sets.push('status = ?'), args.push(p.status);
    if (p.deadline !== undefined) sets.push('deadline = ?'), args.push(p.deadline);
    if (p.seriesId !== undefined) sets.push('series_id = ?'), args.push(p.seriesId);
    if (p.seriesOrder !== undefined) sets.push('series_order = ?'), args.push(p.seriesOrder);
    await c.env.DB.prepare(`UPDATE quests SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...args, now(), q.id).run();
    return c.json({ ok: true });
  });

  app.post('/api/admin/quest-series', async (c) => {
    const parsed = NewSeriesSchema.safeParse(await body(c));
    if (!parsed.success) return invalid(c, parsed.error);
    const robot = robotFor(parsed.data.robotId);
    if (!robot) return fail(c, 400, `No robot "${parsed.data.robotId}" in the team config.`);
    const row = await c.env.DB.prepare('INSERT INTO quest_series (robot_id, title) VALUES (?, ?) RETURNING id').bind(robot.id, parsed.data.title).first<{ id: number }>();
    return c.json({ ok: true, id: row!.id }, 201);
  });
}
