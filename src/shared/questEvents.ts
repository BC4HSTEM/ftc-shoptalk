/**
 * ShopTalk Quest Q2: GitHub moves the steps (docs/quest.md).
 *
 * The season repo's GitHub Action sends ShopTalk what happened on a branch: a push, a pull request opened, merged or
 * closed, a review, a CI result. ShopTalk finds the quest or task the branch belongs to, keeps the event for the
 * quest page, and moves the task along: a pull request opened from a task branch puts the task in review; merged, done.
 *
 * Rules only: no Hono, no D1, so they can be tested directly.
 */
import { z } from 'zod';
import { mayMergeToTeam, robotBranchRoot, type QuestKind, type QuestStatus, type RobotBranchRef, type TaskStatus } from './quest';

export const GITHUB_EVENTS = ['push', 'pr', 'review', 'checks'] as const;
export type GithubEventKind = (typeof GITHUB_EVENTS)[number];

const branchName = z.string().trim().min(1).max(250);
const word = z.string().trim().max(40).optional();

/** One thing GitHub saw, as the season repo's workflow sends it (.github/workflows/shoptalk.yml). */
export const GithubEventSchema = z.object({
  repo: z.string().trim().min(1).max(200),
  event: z.enum(GITHUB_EVENTS),
  /** The branch it happened on: the pushed branch, or a pull request's head branch. */
  branch: branchName,
  /** A pull request's base branch (where it would be merged). */
  base: branchName.optional(),
  /** pr: opened | reopened | ready_for_review | closed. */
  action: word,
  /** pr closed: merged, or closed without merging. */
  merged: z.boolean().optional(),
  number: z.number().int().positive().optional(),
  /** review: approved | changes_requested | commented. checks: success | failure | cancelled | ... */
  state: word,
  /** push: this push made the branch. */
  created: z.boolean().optional(),
  /** push: how many commits it carried. */
  commits: z.number().int().min(0).max(100000).optional(),
  login: z.string().trim().max(60).optional(),
  url: z.string().trim().url().max(500).optional(),
  sha: z.string().trim().regex(/^[0-9a-f]{7,64}$/i).optional(),
});
export type GithubEvent = z.infer<typeof GithubEventSchema>;

/** A pull request's head and base, for the side quest check. */
export const SideQuestAskSchema = z.object({ repo: z.string().trim().min(1).max(200), branch: branchName, base: branchName });

// ---------------------------------------------------------------- where a branch belongs

export type BranchPlace = { robotId: string; kind: 'base' | 'quest' | 'self' | 'task'; rest: string };

/**
 * Which robot a branch is under, and whether it is that robot's main branch, a quest, a side quest or a task branch.
 * `rest` is what follows the folder: the quest's slug, or "<quest slug>-<task slug>" for a task (see taskOf).
 * The longest branch root wins, so bots/mentors/green/... is the mentors' green bot, not a robot called "mentors".
 */
export function placeBranch(branch: string, robots: readonly RobotBranchRef[], template?: string): BranchPlace | null {
  const roots = robots.map((r) => ({ id: r.id, root: robotBranchRoot(r, template) })).sort((a, b) => b.root.length - a.root.length);
  for (const { id, root } of roots) {
    if (branch === `${root}/main`) return { robotId: id, kind: 'base', rest: '' };
    for (const kind of ['quest', 'self', 'task'] as const) {
      const prefix = `${root}/${kind}/`;
      if (branch.startsWith(prefix) && branch.length > prefix.length) return { robotId: id, kind, rest: branch.slice(prefix.length) };
    }
  }
  return null;
}

/**
 * Split a task branch's "<quest slug>-<task slug>" using the robot's quest slugs. Slugs have dashes in them, so the
 * longest quest slug that fits wins: "turret-aim-math" is task "aim-math" of quest "turret", unless a quest
 * "turret-aim" exists, which would then own task "math".
 */
export function taskOf(rest: string, questSlugs: readonly string[]): { questSlug: string; taskSlug: string } | null {
  const fits = questSlugs.filter((s) => rest.startsWith(`${s}-`) && rest.length > s.length + 1).sort((a, b) => b.length - a.length);
  return fits.length ? { questSlug: fits[0], taskSlug: rest.slice(fits[0].length + 1) } : null;
}

// ---------------------------------------------------------------- moving a task along

/**
 * A task's status after a GitHub event on its branch. Only pull requests move it: opened (or reopened, or out of
 * draft) → review; merged → done; closed without merging → back to its coder (or open if nobody has it).
 * Done never goes backwards: a mentor can still change it by hand.
 */
export function taskStatusAfter(task: { status: TaskStatus; coderId: number | null }, e: Pick<GithubEvent, 'event' | 'action' | 'merged'>): TaskStatus {
  if (task.status === 'done' || e.event !== 'pr') return task.status;
  if (e.action === 'opened' || e.action === 'reopened' || e.action === 'ready_for_review') return 'review';
  if (e.action === 'closed') {
    if (e.merged) return 'done';
    if (task.status === 'review') return task.coderId != null ? 'claimed' : 'open';
  }
  return task.status;
}

// ---------------------------------------------------------------- the side quest check

export type SideQuestVerdict = { applies: boolean; allowed: boolean; message: string };

/**
 * A pull request from a side quest branch (…/self/…) into anything that isn't another side quest branch is going to
 * the team. That's fine once a mentor has approved the side quest for the team; until then the check says how.
 * It never stops anyone exploring: the side quest branch itself is always theirs.
 */
export function sideQuestCheck(
  head: BranchPlace | null,
  base: BranchPlace | null,
  quest: { kind: QuestKind; status: QuestStatus; title: string } | null,
): SideQuestVerdict {
  if (!head || head.kind !== 'self' || base?.kind === 'self') {
    return { applies: false, allowed: true, message: 'Not a side quest going to the team: nothing to check.' };
  }
  if (!quest) {
    return {
      applies: true,
      allowed: false,
      message:
        "ShopTalk doesn't know a side quest for this branch. Start one in ShopTalk (Quests → Start a side quest) with this title, or ask a mentor. Your branch is still yours to explore on.",
    };
  }
  if (mayMergeToTeam(quest)) return { applies: true, allowed: true, message: `A mentor approved “${quest.title}” for the team. It may be merged.` };
  return {
    applies: true,
    allowed: false,
    message:
      `“${quest.title}” is a side quest a mentor hasn't approved for the team yet. Keep exploring on your branch. ` +
      'When it is ready, open it in ShopTalk and tap Propose to the team. Once a mentor approves, push again or re-run this check.',
  };
}

// ---------------------------------------------------------------- words for the quest page

export type QuestEvent = {
  id: number;
  taskId: number | null;
  event: GithubEventKind;
  action: string | null;
  state: string | null;
  merged: number | null;
  prNumber: number | null;
  commits: number | null;
  created: number | null;
  login: string | null;
  url: string | null;
  createdAt: string;
  /** On a task: the student coding it, and the GitHub username a mentor saved for them (null: not set). */
  coderName?: string | null;
  coderLogin?: string | null;
};

/**
 * Work on a student's task branch from a GitHub account that isn't theirs: a push, or opening a pull request. Merges,
 * reviews and checks are left out, since a mentor or GitHub does those. Needs the student's username on the roster.
 */
export function wrongAccount(e: Pick<QuestEvent, 'event' | 'action' | 'login' | 'coderLogin'>): boolean {
  const work = e.event === 'push' || (e.event === 'pr' && e.action !== 'closed');
  return Boolean(work && e.login && e.coderLogin && e.login.toLowerCase() !== e.coderLogin.toLowerCase());
}

/** One line for the quest page, e.g. "Pull request #12 merged". */
export function describeEvent(e: Pick<QuestEvent, 'event' | 'action' | 'state' | 'merged' | 'prNumber' | 'commits' | 'created'>): string {
  const pr = e.prNumber ? `Pull request #${e.prNumber}` : 'Pull request';
  switch (e.event) {
    case 'push': {
      const n = e.commits ?? 0;
      const pushed = n ? `pushed ${n} commit${n === 1 ? '' : 's'}` : 'pushed';
      return e.created ? `Branch made and ${pushed}` : pushed[0].toUpperCase() + pushed.slice(1);
    }
    case 'pr':
      if (e.action === 'closed') return e.merged ? `${pr} merged` : `${pr} closed without merging`;
      if (e.action === 'ready_for_review') return `${pr} ready for review`;
      return `${pr} ${e.action === 'reopened' ? 'reopened' : 'opened'}`;
    case 'review':
      return e.state === 'approved' ? 'Review: approved' : e.state === 'changes_requested' ? 'Review: changes asked for' : 'Review: comments';
    case 'checks':
      return e.state === 'success' ? 'Robot checks passed' : e.state === 'failure' ? 'Robot checks failed' : `Robot checks: ${e.state ?? 'finished'}`;
  }
}

/** Good, bad or just news, for the colour of the line. */
export function eventTone(e: Pick<QuestEvent, 'event' | 'state' | 'merged' | 'action'>): 'good' | 'bad' | 'info' {
  if (e.event === 'checks') return e.state === 'success' ? 'good' : e.state === 'failure' ? 'bad' : 'info';
  if (e.event === 'review') return e.state === 'approved' ? 'good' : e.state === 'changes_requested' ? 'bad' : 'info';
  if (e.event === 'pr' && e.action === 'closed') return e.merged ? 'good' : 'info';
  return 'info';
}
