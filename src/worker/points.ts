/**
 * Team points (docs/points.md). The rules are in src/shared/points.ts; this file gathers what people did from D1.
 *
 * GET /api/points/me      the signed-in person's points, level, badges and what to try next (needs their own PIN)
 * GET /api/points/team    team totals by robot and topic, contributors alphabetical; mentors also see each person
 * GET /api/public/points  team and robot totals for the team website: no names
 */
import type { Team } from './teams';
import type { Context, Hono } from 'hono';
import type { Who } from './auth';
import { seasonIdForDate } from '../shared/season';
import {
  commitPerson,
  myPoints,
  namePerson,
  publicPoints,
  teamPoints,
  type Activity,
  type ProfilePart,
  type RosterRef,
  type Step,
} from '../shared/points';

type AppEnv = { Bindings: { DB: D1Database }; Variables: { who: Who; team: Team } };
type C = Context<AppEnv>;

const SEASON = /^\d{4}-\d{4}$/;

interface Person extends RosterRef {
  active: boolean;
}

/** Everything anyone on the roster did this season, as activities. Work nobody can be matched to still counts for the team (personId 0). */
export async function seasonActivities(db: D1Database, season: string, teamId = 'home'): Promise<{ list: Activity[]; people: Person[] }> {
  const [roster, captures, measurements, commits, tasks, roles] = await db.batch([
    db.prepare('SELECT id, name, active, github_login AS githubLogin FROM roster WHERE team_id = ? ORDER BY id').bind(teamId),
    db.prepare(
      `SELECT author_id AS authorId, author, robot_id AS robotId, subsystem_id AS topic, step_id AS stepId, published_at AS publishedAt
         FROM captures WHERE team_id = ? AND season = ?`,
    ).bind(teamId, season),
    db.prepare(
      `SELECT author_id AS authorId, author, robot_id AS robotId, subsystem_id AS topic, step_id AS stepId FROM measurements WHERE team_id = ? AND season = ?`,
    ).bind(teamId, season),
    db.prepare(`SELECT author, login, robot_id AS robotId, subsystem_id AS topic, step_id AS stepId FROM commits WHERE team_id = ? AND season = ?`).bind(teamId, season),
    db.prepare(
      `SELECT t.coder_id AS personId, q.robot_id AS robotId, t.updated_at AS at
         FROM quest_tasks t JOIN quests q ON q.id = t.quest_id WHERE q.team_id = ? AND t.status = 'done' AND t.coder_id IS NOT NULL`,
    ).bind(teamId),
    db.prepare(`SELECT m.person_id AS personId, q.robot_id AS robotId, m.joined_at AS at FROM quest_members m JOIN quests q ON q.id = m.quest_id WHERE q.team_id = ?`).bind(teamId),
  ]);
  const people = (roster.results as { id: number; name: string; active: number; githubLogin: string | null }[]).map((p) => ({
    ...p,
    active: Boolean(p.active),
  }));
  type Row = { authorId?: number | null; author: string | null; robotId: string | null; topic: string | null; stepId: string | null };
  const who = (r: Row) => r.authorId ?? namePerson(r.author, people) ?? 0;
  const list: Activity[] = [];
  for (const r of captures.results as (Row & { publishedAt: string | null })[]) {
    const base = { personId: who(r), robotId: r.robotId, topic: r.topic, stepId: r.stepId };
    list.push({ ...base, kind: 'capture' });
    if (r.publishedAt) list.push({ ...base, kind: 'published', stepId: null });
  }
  for (const r of measurements.results as Row[]) list.push({ personId: who(r), kind: 'measurement', robotId: r.robotId, topic: r.topic, stepId: r.stepId });
  for (const r of commits.results as (Row & { login: string | null })[]) {
    list.push({ personId: commitPerson(r.author ?? '', r.login, people) ?? 0, kind: 'commit', robotId: r.robotId, topic: r.topic, stepId: r.stepId });
  }
  const inSeason = (at: string | null) => Boolean(at) && seasonIdForDate(String(at).slice(0, 10)) === season;
  for (const r of tasks.results as { personId: number; robotId: string; at: string }[]) {
    if (inSeason(r.at)) list.push({ personId: r.personId, kind: 'task', robotId: r.robotId, topic: null, stepId: null });
  }
  for (const r of roles.results as { personId: number; robotId: string; at: string }[]) {
    if (inSeason(r.at)) list.push({ personId: r.personId, kind: 'quest', robotId: r.robotId, topic: null, stepId: null });
  }
  return { list, people };
}

/** The parts of someone's team profile they have filled in. A profile isn't tied to a season, so it counts every season. */
export async function profileParts(db: D1Database, personId: number): Promise<ProfilePart[]> {
  const p = await db
    .prepare(
      `SELECT team_role AS teamRole, seasons, fll_years AS fllYears, future_plans AS futurePlans, photo_key AS photo,
              (SELECT COUNT(*) FROM member_items i WHERE i.roster_id = ?1) AS items
         FROM member_profiles WHERE roster_id = ?1`,
    )
    .bind(personId)
    .first<Record<ProfilePart, string | number | null>>();
  if (!p) return [];
  const filled = (v: string | number | null) => v !== null && v !== '' && v !== '[]' && v !== 0;
  return (Object.keys(p) as ProfilePart[]).filter((k) => filled(p[k]));
}

function profileActivities(personId: number, parts: ProfilePart[]): Activity[] {
  return parts.map(() => ({ personId, kind: 'profile' as const, robotId: null, topic: null, stepId: null }));
}

/** Everyone's profile parts at once, for the team totals. */
async function allProfileActivities(db: D1Database, teamId: string): Promise<Activity[]> {
  const { results } = await db
    .prepare(
      `SELECT p.roster_id AS id, p.team_role AS teamRole, p.seasons, p.fll_years AS fllYears, p.future_plans AS futurePlans,
              p.photo_key AS photo, (SELECT COUNT(*) FROM member_items i WHERE i.roster_id = p.roster_id) AS items
         FROM member_profiles p JOIN roster r ON r.id = p.roster_id WHERE r.team_id = ?`,
    )
    .bind(teamId)
    .all<{ id: number } & Record<ProfilePart, string | number | null>>();
  const filled = (v: string | number | null) => v !== null && v !== '' && v !== '[]' && v !== 0;
  return results.flatMap(({ id, ...p }) =>
    profileActivities(
      id,
      (Object.keys(p) as ProfilePart[]).filter((k) => filled(p[k])),
    ),
  );
}

export function registerPointsRoutes(app: Hono<AppEnv>, opts: { steps: (c: C) => Step[]; currentSeason: (c: C) => string; team: (c: C) => string }) {
  const seasonOf = (c: C) => c.req.query('season') ?? opts.currentSeason(c);
  const badSeason = (c: C) => c.json({ ok: false, error: 'season is like 2026-2027' }, 400);

  app.get('/api/points/me', async (c) => {
    const person = c.get('who').person;
    if (!person) return c.json({ ok: false, error: 'Type your own PIN first, so ShopTalk knows whose points to show.' }, 401);
    const season = seasonOf(c);
    if (!SEASON.test(season)) return badSeason(c);
    const { list, people } = await seasonActivities(c.env.DB, season, opts.team(c));
    const parts = await profileParts(c.env.DB, person.id);
    const mine = [...list.filter((a) => a.personId === person.id), ...profileActivities(person.id, parts)];
    const me = people.find((p) => p.id === person.id);
    return c.json({ ok: true, ...myPoints(season, person.name, mine, opts.steps(c), { profile: parts, hasGithub: Boolean(me?.githubLogin) }) });
  });

  app.get('/api/points/team', async (c) => {
    const season = seasonOf(c);
    if (!SEASON.test(season)) return badSeason(c);
    const { list, people } = await seasonActivities(c.env.DB, season, opts.team(c));
    const all = [...list, ...(await allProfileActivities(c.env.DB, opts.team(c)))];
    return c.json({ ok: true, ...teamPoints(season, all, people, c.get('who').role === 'mentor') });
  });

  app.get('/api/public/points', async (c) => {
    const season = seasonOf(c);
    if (!SEASON.test(season)) return badSeason(c);
    const { list } = await seasonActivities(c.env.DB, season, opts.team(c));
    c.header('cache-control', 'public, max-age=300');
    return c.json({ ok: true, ...publicPoints(season, list) });
  });
}
