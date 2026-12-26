/**
 * ShopTalk Quest Q2: GitHub events on quest branches (rules in src/shared/questEvents.ts). Called by the
 * /api/ingest/github* routes in index.ts, which check the GitHub Action's token first.
 */
import type { RobotBranchRef, TaskStatus } from '../shared/quest';
import { placeBranch, sideQuestCheck, taskOf, taskStatusAfter, type BranchPlace, type GithubEvent, type QuestEvent } from '../shared/questEvents';

type QuestHit = { id: number; kind: 'team' | 'self'; status: string; title: string; slug: string };
type TaskHit = { id: number; status: TaskStatus; coderId: number | null };
export type EventMatch = { questId: number; taskId: number | null; place: BranchPlace['kind']; taskStatus?: TaskStatus };

/** The quest (and task) a branch belongs to, if ShopTalk knows one. */
async function find(db: D1Database, place: BranchPlace): Promise<{ quest: QuestHit; task: (TaskHit & { slug: string }) | null } | null> {
  if (place.kind === 'base') return null;
  const cols = 'id, kind, status, title, slug';
  if (place.kind === 'quest' || place.kind === 'self') {
    const quest = await db.prepare(`SELECT ${cols} FROM quests WHERE robot_id = ? AND slug = ?`).bind(place.robotId, place.rest).first<QuestHit>();
    return quest ? { quest, task: null } : null;
  }
  const { results } = await db.prepare(`SELECT ${cols} FROM quests WHERE robot_id = ?`).bind(place.robotId).all<QuestHit>();
  const split = taskOf(place.rest, results.map((q) => q.slug));
  if (!split) return null;
  const quest = results.find((q) => q.slug === split.questSlug)!;
  const task = await db
    .prepare('SELECT id, status, coder_id AS coderId, slug FROM quest_tasks WHERE quest_id = ? AND slug = ?')
    .bind(quest.id, split.taskSlug)
    .first<TaskHit & { slug: string }>();
  return task ? { quest, task } : null;
}

export function questGithub(robots: readonly RobotBranchRef[], template?: string) {
  const place = (branch: string) => placeBranch(branch, robots, template);

  /** Keep one GitHub event on the quest it belongs to, and move its task along. Branches ShopTalk doesn't know are ignored. */
  async function record(db: D1Database, e: GithubEvent): Promise<EventMatch | null> {
    const where = place(e.branch);
    const hit = where && (await find(db, where));
    if (!where || !hit) return null;
    const steps = [
      db
        .prepare(
          `INSERT INTO quest_events (quest_id, task_id, event, action, state, merged, pr_number, commits, created, branch, base, login, url, sha)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          hit.quest.id,
          hit.task?.id ?? null,
          e.event,
          e.action ?? null,
          e.state ?? null,
          e.merged == null ? null : e.merged ? 1 : 0,
          e.number ?? null,
          e.commits ?? null,
          e.created == null ? null : e.created ? 1 : 0,
          e.branch,
          e.base ?? null,
          e.login ?? null,
          e.url ?? null,
          e.sha ?? null,
        ),
    ];
    let taskStatus: TaskStatus | undefined;
    if (hit.task) {
      taskStatus = taskStatusAfter(hit.task, e);
      if (taskStatus !== hit.task.status) {
        steps.push(db.prepare('UPDATE quest_tasks SET status = ?, updated_at = ? WHERE id = ?').bind(taskStatus, new Date().toISOString(), hit.task.id));
      }
    }
    await db.batch(steps);
    return { questId: hit.quest.id, taskId: hit.task?.id ?? null, place: where.kind, ...(taskStatus ? { taskStatus } : {}) };
  }

  /** May this side quest branch be merged into that base? */
  async function sideQuest(db: D1Database, branch: string, base: string) {
    const head = place(branch);
    const hit = head && head.kind === 'self' ? await find(db, head) : null;
    const quest = hit ? { kind: hit.quest.kind, status: hit.quest.status as never, title: hit.quest.title } : null;
    return sideQuestCheck(head, place(base), quest);
  }

  return { record, sideQuest };
}

/** The newest GitHub events of one quest, for its page. */
export async function questEvents(db: D1Database, questId: number, limit = 40): Promise<QuestEvent[]> {
  const { results } = await db
    .prepare(
      // Who is coding the task, and their GitHub username, so the page can spot work from another account (wrongAccount).
      `SELECT e.id, e.task_id AS taskId, e.event, e.action, e.state, e.merged, e.pr_number AS prNumber, e.commits, e.created, e.login, e.url,
              e.created_at AS createdAt, r.name AS coderName, r.github_login AS coderLogin
       FROM quest_events e LEFT JOIN quest_tasks t ON t.id = e.task_id LEFT JOIN roster r ON r.id = t.coder_id
       WHERE e.quest_id = ? ORDER BY e.id DESC LIMIT ?`,
    )
    .bind(questId, limit)
    .all<QuestEvent>();
  return results;
}
