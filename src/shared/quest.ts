/**
 * ShopTalk Quest: coding challenges, worked the PARTY way (docs/quest.md).
 *
 * - A mentor posts a team challenge (a quest) for a robot. Students accept it in a role, split it into tasks and
 *   claim tasks, each on its own branch, so several people work on one quest without trampling each other.
 * - A student can propose a team challenge (a mentor approves it), or start a side quest to explore on their
 *   own. A side quest never touches team branches until a mentor approves bringing it to the team.
 *
 * Rules only: no Hono, no D1, so they can be tested directly.
 */
import { z } from 'zod';

export const QUEST_KINDS = ['team', 'self'] as const;
export type QuestKind = (typeof QUEST_KINDS)[number];

/**
 * - self: a student's own challenge, theirs to explore; it stays off team branches.
 * - proposed: waiting for a mentor (a student's team challenge, or a side quest asking to join the team).
 * - open: a team challenge people can accept.
 * - declined: a proposed team challenge a mentor said no to (with a note). Its author can edit and propose again.
 * - done, archived: finished, or put away.
 */
export const QUEST_STATUSES = ['self', 'proposed', 'open', 'declined', 'done', 'archived'] as const;
export type QuestStatus = (typeof QUEST_STATUSES)[number];

/** What someone does on a quest. Every role earns credit; only coders claim tasks. */
export const QUEST_ROLES = ['coder', 'tester', 'reviewer', 'media'] as const;
export type QuestRole = (typeof QUEST_ROLES)[number];

export const ROLE_LABELS: Record<QuestRole, string> = {
  coder: 'Coder',
  tester: 'Tester / driver',
  reviewer: 'Reviewer',
  media: 'Media',
};
export const ROLE_HINTS: Record<QuestRole, string> = {
  coder: 'claim a task and write it on its own branch',
  tester: 'drive it in the simulator, then on the robot, and check it against "done when"',
  reviewer: "review teammates' pull requests",
  media: 'film and photograph it working, for the notebook',
};

export const TASK_STATUSES = ['open', 'claimed', 'review', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Deadlines are stored but not shown or asked for while this is off (a team choice, see docs/quest.md). */
export const DEADLINES_ON = false;

// ---------------------------------------------------------------- input

const text = (max: number, what: string) => z.string().trim().min(1, `Write the ${what}`).max(max, `Keep the ${what} under ${max} characters`);
const optionalText = (max: number) => z.string().trim().max(max).optional().transform((s) => (s ? s : undefined));

/** A path in the season repo, e.g. TeamCode/src/main/java/org/firstinspires/ftc/teamcode/mechanisms/Turret.java. */
const repoPath = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[\w.@-]+(\/[\w.@-]+)*$/, 'A file path in the repo, like TeamCode/src/main/java/.../Turret.java')
  .refine((p) => !p.split('/').includes('..'), 'No ".." in file paths');

export const NewQuestSchema = z.object({
  kind: z.enum(QUEST_KINDS).default('team'),
  robotId: z.string().trim().min(1, 'Pick a robot'),
  title: text(80, 'title'),
  /** P: Pinpoint the Problem, in plain words. */
  problem: text(2000, 'problem'),
  /** A: Analyze & Brainstorm: ideas, what to look at first. Optional. */
  plan: optionalText(4000),
  /** What counts as done, so the tester can check it. */
  doneWhen: text(1000, '"done when"'),
});
export type NewQuest = z.infer<typeof NewQuestSchema>;

export const QuestPatchSchema = z
  .object({ title: text(80, 'title'), problem: text(2000, 'problem'), plan: z.string().trim().max(4000), doneWhen: text(1000, '"done when"') })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Send at least one of title, problem, plan, doneWhen');

export const MentorQuestPatchSchema = z
  .object({
    status: z.enum(['open', 'done', 'archived']),
    deadline: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Deadline is YYYY-MM-DD'), z.null()]),
    seriesId: z.union([z.number().int().positive(), z.null()]),
    seriesOrder: z.union([z.number().int().min(0).max(999), z.null()]),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Send at least one of status, deadline, seriesId, seriesOrder');

export const ReviewSchema = z.object({ decision: z.enum(['approve', 'decline']), note: optionalText(1000) });

export const NewTaskSchema = z.object({
  title: text(80, 'task title'),
  details: optionalText(4000),
  /** Files the task expects to change, so two tasks that touch the same file are spotted before anyone starts. */
  files: z.array(repoPath).max(20).default([]),
});
export const TaskPatchSchema = z
  .object({ title: text(80, 'task title'), details: z.string().trim().max(4000), files: z.array(repoPath).max(20), status: z.enum(TASK_STATUSES) })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Send at least one of title, details, files, status');

export const NewSeriesSchema = z.object({ robotId: z.string().trim().min(1), title: text(80, 'series title') });

export const MemberSchema = z.object({ role: z.enum(QUEST_ROLES) });

// ---------------------------------------------------------------- branches

/**
 * A short, safe branch word from a title: "Turret aims at the CELL!" → "turret-aims-at-the-cell".
 * Branch names never carry a student's name: the season repo is public, and git already records who committed.
 */
export function slugify(title: string, max = 40): string {
  const s = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length <= max) return s || 'quest';
  const cut = s.slice(0, max);
  if (s[max] === '-') return cut;   // the cut ends exactly at a word's end
  const dash = cut.lastIndexOf('-');
  return (dash > max / 2 ? cut.slice(0, dash) : cut).replace(/-+$/, '');
}

/** The first of slug, slug-2, slug-3… not in `taken`. */
export function uniqueSlug(slug: string, taken: ReadonlySet<string>): string {
  if (!taken.has(slug)) return slug;
  for (let n = 2; ; n++) if (!taken.has(`${slug}-${n}`)) return `${slug}-${n}`;
}

export type RobotBranchRef = { id: string; branchRoot?: string };
export const DEFAULT_BRANCH_ROOT = 'bots/{robot}';

/**
 * Where a robot's branches live: its own branchRoot from the config (e.g. bots/mentors/green), or the team's
 * quest.branchRoot with {robot} filled in (bots/orange).
 */
export const robotBranchRoot = (r: RobotBranchRef, template = DEFAULT_BRANCH_ROOT) => r.branchRoot ?? template.replaceAll('{robot}', r.id);

/**
 * The branches a quest uses. Quest and task branches sit under different folders on purpose: git can't have a branch
 * "x" and a branch "x/y" at the same time.
 *
 * With the default layout (quest.branchRoot "bots/{robot}"):
 * - team quest: bots/<robot>/quest/<quest>, merged into bots/<robot>/main by a mentor;
 *   each task: bots/<robot>/task/<quest>-<task>, merged into the quest branch.
 * - self quest: bots/<robot>/self/<quest>, never merged into a team branch until a mentor approves it.
 */
export function questBranch(robot: RobotBranchRef, q: { kind: QuestKind; slug: string }, template?: string): string {
  return `${robotBranchRoot(robot, template)}/${q.kind === 'self' ? 'self' : 'quest'}/${q.slug}`;
}
export function taskBranch(robot: RobotBranchRef, questSlug: string, taskSlug: string, template?: string): string {
  return `${robotBranchRoot(robot, template)}/task/${questSlug}-${taskSlug}`;
}
/** Where a quest's work is merged when it is finished. */
export const questBase = (robot: RobotBranchRef, template?: string) => `${robotBranchRoot(robot, template)}/main`;

/** Role names: the team's own from the config, else ours. */
export const roleLabel = (role: QuestRole, custom: Partial<Record<QuestRole, string>> = {}) => custom[role] ?? ROLE_LABELS[role];

/** True when a quest's work may go into team branches: a team quest a mentor opened (or finished). */
export const mayMergeToTeam = (q: { kind: QuestKind; status: QuestStatus }) => q.kind === 'team' && (q.status === 'open' || q.status === 'done');

// ---------------------------------------------------------------- who may do what

export type Actor = { mentor: boolean; personId: number | null };
export type QuestFacts = { kind: QuestKind; status: QuestStatus; ownerId: number | null };

type Refusal = { ok: false; status: 401 | 403 | 409; error: string };
type Verdict = { ok: true } | Refusal;
const yes: Verdict = { ok: true };
const no = (status: Refusal['status'], error: string): Refusal => ({ ok: false, status, error });
export const SIGN_IN_FIRST = 'Sign in with your own PIN first, so ShopTalk knows whose quest this is.';

/** Status and kind of a new quest, or why this person can't create it. */
export function createAs(actor: Actor, kind: QuestKind): { ok: true; status: QuestStatus } | Refusal {
  if (actor.mentor) return kind === 'self' ? no(409, 'Side quests are for students. Post a team challenge instead.') : { ok: true, status: 'open' };
  if (actor.personId == null) return no(401, SIGN_IN_FIRST);
  return { ok: true, status: kind === 'self' ? 'self' : 'proposed' };
}

/** Change the words: mentors always; the author while it is theirs (self, proposed or declined). */
export function mayEdit(actor: Actor, q: QuestFacts): Verdict {
  if (actor.mentor) return yes;
  if (actor.personId == null) return no(401, SIGN_IN_FIRST);
  if (q.ownerId !== actor.personId) return no(403, 'Only its author or a mentor can change this challenge.');
  return q.status === 'self' || q.status === 'proposed' || q.status === 'declined' ? yes : no(409, 'A mentor has opened this challenge; ask a mentor to change it.');
}

/** Ask a mentor to approve: a side quest joining the team, or a declined team challenge, edited, trying again. */
export function mayPropose(actor: Actor, q: QuestFacts): Verdict {
  if (actor.personId == null) return no(401, SIGN_IN_FIRST);
  if (q.ownerId !== actor.personId) return no(403, 'Only its author can propose this challenge.');
  return q.status === 'self' || q.status === 'declined' ? yes : no(409, `This challenge is ${q.status}; there is nothing to propose.`);
}

/** What a mentor's approve or decline does. Approving makes it a team quest; declining a side quest leaves it the author's. */
export function review(q: QuestFacts, decision: 'approve' | 'decline'): { ok: true; kind: QuestKind; status: QuestStatus } | Refusal {
  if (q.status !== 'proposed') return no(409, `Only proposed challenges are reviewed; this one is ${q.status}.`);
  if (decision === 'approve') return { ok: true, kind: 'team', status: 'open' };
  return { ok: true, kind: q.kind, status: q.kind === 'self' ? 'self' : 'declined' };
}

/** Accept a quest in a role. Team quests once open; a side quest is its author's alone. */
export function mayJoin(actor: Actor, q: QuestFacts): Verdict {
  if (actor.personId == null) return no(401, SIGN_IN_FIRST);
  if (q.kind === 'self') return q.ownerId === actor.personId ? yes : no(403, "This is someone's side quest: theirs to explore.");
  return q.status === 'open' ? yes : no(409, q.status === 'proposed' ? 'A mentor has not opened this challenge yet.' : `This challenge is ${q.status}.`);
}

/** Add or change tasks: mentors on any quest; the author on their own side quest. */
export function mayPlanTasks(actor: Actor, q: QuestFacts): Verdict {
  if (actor.mentor) return yes;
  if (actor.personId == null) return no(401, SIGN_IN_FIRST);
  if (q.kind === 'self' && q.ownerId === actor.personId) return yes;
  return no(403, 'Mentors split team challenges into tasks. Suggest one to a mentor.');
}

/**
 * Add a task. Anyone who may plan; and any student who may join an open team quest, so a quest never waits on a
 * mentor's breakdown. A student's own task is claimed for them at once (`selfClaim`).
 */
export function mayAddTask(actor: Actor, q: QuestFacts): { ok: true; selfClaim?: boolean } | Refusal {
  const plan = mayPlanTasks(actor, q);
  if (plan.ok) return plan;
  const join = mayJoin(actor, q);
  return join.ok ? { ok: true, selfClaim: true } : join;
}

/**
 * Change a task. Planners change anything; the task's own coder changes its words and files (often they only learn
 * which files once they start), but not its status, which a mentor sets when the work is checked.
 */
export function mayEditTask(actor: Actor, q: QuestFacts, task: { coderId: number | null }, patch: { status?: unknown }): Verdict {
  const plan = mayPlanTasks(actor, q);
  if (plan.ok) return plan;
  if (actor.personId != null && task.coderId === actor.personId) {
    return patch.status === undefined ? yes : no(403, 'A mentor marks the task done once they have seen it work.');
  }
  return plan;
}

/** Claim a task to code it. Needs to be someone who may join the quest; one coder per task. */
export function mayClaim(actor: Actor, q: QuestFacts, task: { coderId: number | null; status: TaskStatus }): Verdict {
  const join = mayJoin(actor, q);
  if (!join.ok) return join;
  if (task.status === 'done') return no(409, 'That task is already done.');
  if (task.coderId != null && task.coderId !== actor.personId) return no(409, 'Someone else has claimed that task. Pick another, or ask them to pair.');
  return yes;
}

/** Let go of a task: its coder, or a mentor. */
export function mayRelease(actor: Actor, task: { coderId: number | null }): Verdict {
  if (actor.mentor) return yes;
  if (actor.personId == null) return no(401, SIGN_IN_FIRST);
  return task.coderId === actor.personId ? yes : no(403, 'Only the person who claimed it, or a mentor, can let it go.');
}

// ---------------------------------------------------------------- trampling

export type TaskFiles = { taskId: number; questId: number; title: string; files: string[]; status: TaskStatus };
export type Overlap = { file: string; tasks: { taskId: number; questId: number; title: string }[] };

/**
 * Files more than one unfinished task expects to change. Two people editing the same file on different branches
 * is how merges get hard, so the board shows these before anyone starts.
 */
export function overlaps(tasks: readonly TaskFiles[]): Overlap[] {
  const byFile = new Map<string, TaskFiles[]>();
  for (const t of tasks) {
    if (t.status === 'done') continue;
    for (const f of new Set(t.files)) byFile.set(f, [...(byFile.get(f) ?? []), t]);
  }
  return [...byFile.entries()]
    .filter(([, ts]) => ts.length > 1)
    .map(([file, ts]) => ({ file, tasks: ts.map(({ taskId, questId, title }) => ({ taskId, questId, title })) }))
    .sort((a, b) => a.file.localeCompare(b.file));
}
