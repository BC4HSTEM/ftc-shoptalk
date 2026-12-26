/**
 * Team points (docs/points.md): what each person has done in ShopTalk and the season repo, as points, a level,
 * badges and "what to try next". Worked out from what is already stored (captures, measurements, commits, quests,
 * profiles), so nothing new is kept and nothing can be gamed by tapping a button.
 *
 * Points are for progress, not ranking: a person sees their own; the team page shows totals by robot and topic with
 * contributors in alphabetical order; the public website shows team and robot totals only, never names.
 */

export type ActivityKind = 'capture' | 'published' | 'measurement' | 'commit' | 'task' | 'quest' | 'profile';

/** One thing someone did. robotId and topic (a subsystem, e.g. intake) are null when it isn't about one robot or topic. */
export interface Activity {
  personId: number;
  kind: ActivityKind;
  robotId: string | null;
  topic: string | null;
  /** The PARTY step it was filed under, when it has one. */
  stepId: string | null;
}

export const POINTS: Record<ActivityKind, number> = {
  capture: 5, // a note, photo or video from the shop
  published: 5, // extra when a mentor puts that note on the team website
  measurement: 3,
  commit: 5, // a PARTY commit in the season repo
  task: 10, // a quest task done
  quest: 2, // taking a role on a quest (coder, tester, reviewer, media)
  profile: 2, // each part of your team profile you fill in
};

export const KIND_LABELS: Record<ActivityKind, string> = {
  capture: 'Shop notes',
  published: 'On the team website',
  measurement: 'Measurements',
  commit: 'PARTY commits',
  task: 'Quest tasks done',
  quest: 'Quest roles',
  profile: 'Profile',
};

/** Carrot-themed levels, after Garrett. `at` is the points needed. */
export const LEVELS = [
  { at: 0, name: 'Seed' },
  { at: 20, name: 'Sprout' },
  { at: 50, name: 'Seedling' },
  { at: 100, name: 'Leafy' },
  { at: 175, name: 'Deep Root' },
  { at: 275, name: 'Carrot' },
  { at: 400, name: 'Golden Carrot' },
] as const;

export interface Level {
  name: string;
  /** The next level, and the points still needed; null at the top. */
  next: { name: string; needed: number } | null;
}

export function levelFor(points: number): Level {
  let i = 0;
  while (i + 1 < LEVELS.length && points >= LEVELS[i + 1].at) i++;
  const next = LEVELS[i + 1];
  return { name: LEVELS[i].name, next: next ? { name: next.name, needed: next.at - points } : null };
}

export interface TopicTotal {
  topic: string | null;
  points: number;
}
export interface BotTotal {
  robotId: string | null;
  points: number;
  topics: TopicTotal[];
}

export const pointsOf = (list: Activity[]) => list.reduce((n, a) => n + POINTS[a.kind], 0);

/** Totals by robot, then topic inside each robot. Robots and topics with the most points first; "no robot" last. */
export function byBot(list: Activity[]): BotTotal[] {
  const bots = new Map<string | null, Map<string | null, number>>();
  for (const a of list) {
    const topics = bots.get(a.robotId) ?? new Map<string | null, number>();
    topics.set(a.topic, (topics.get(a.topic) ?? 0) + POINTS[a.kind]);
    bots.set(a.robotId, topics);
  }
  const lastIfNull = <T extends { points: number }>(key: (t: T) => string | null) => (x: T, y: T) =>
    Number(key(x) === null) - Number(key(y) === null) || y.points - x.points || String(key(x)).localeCompare(String(key(y)));
  return [...bots]
    .map(([robotId, topics]) => ({
      robotId,
      points: [...topics.values()].reduce((n, p) => n + p, 0),
      topics: [...topics].map(([topic, points]) => ({ topic, points })).sort(lastIfNull<TopicTotal>((t) => t.topic)),
    }))
    .sort(lastIfNull<BotTotal>((b) => b.robotId));
}

export interface Badge {
  id: string;
  name: string;
  how: string;
}

export const BADGES: Badge[] = [
  { id: 'first-note', name: 'First note', how: 'Save a note from the shop.' },
  { id: 'on-the-website', name: 'On the website', how: 'Have a mentor publish one of your notes on the team website.' },
  { id: 'first-commit', name: 'First commit', how: 'Push a PARTY commit to the season repo.' },
  { id: 'measurer', name: 'Measurer', how: 'Log 3 measurements.' },
  { id: 'both-tracks', name: 'Build and dev', how: 'Do both: a shop note and a PARTY commit.' },
  { id: 'full-party', name: 'Full PARTY', how: 'Have an entry for every PARTY step.' },
  { id: 'quester', name: 'Quester', how: 'Finish a quest task.' },
  { id: 'profile-done', name: 'Profile done', how: 'Fill in every part of your team profile.' },
];

export const PROFILE_PARTS = ['teamRole', 'seasons', 'fllYears', 'futurePlans', 'photo', 'items'] as const;
export type ProfilePart = (typeof PROFILE_PARTS)[number];
export const PROFILE_LABELS: Record<ProfilePart, string> = {
  teamRole: 'your team role',
  seasons: 'your FTC seasons',
  fllYears: 'your FLL years',
  futurePlans: 'your future plans',
  photo: 'a picture',
  items: 'something you are proud of',
};

export interface Step {
  id: string;
  letter: string;
  name: string;
}

export interface PersonContext {
  /** Profile parts filled in. */
  profile: ProfilePart[];
  /** A mentor has put their GitHub username on the roster, so commits can be matched to them. */
  hasGithub: boolean;
}

export function earnedBadges(list: Activity[], steps: Step[], ctx: PersonContext): string[] {
  const has = (k: ActivityKind) => list.some((a) => a.kind === k);
  const count = (k: ActivityKind) => list.filter((a) => a.kind === k).length;
  const stepIds = new Set(list.map((a) => a.stepId).filter(Boolean));
  const out: string[] = [];
  if (has('capture')) out.push('first-note');
  if (has('published')) out.push('on-the-website');
  if (has('commit')) out.push('first-commit');
  if (count('measurement') >= 3) out.push('measurer');
  if (has('capture') && has('commit')) out.push('both-tracks');
  if (steps.length && steps.every((s) => stepIds.has(s.id))) out.push('full-party');
  if (has('task')) out.push('quester');
  if (PROFILE_PARTS.every((p) => ctx.profile.includes(p))) out.push('profile-done');
  return out;
}

export interface NextStep {
  text: string;
  /** Points it would earn, when it earns a set number. */
  points: number | null;
  /** A ShopTalk path to go and do it, when there is one. */
  path: string | null;
}

/** Up to three friendly suggestions, the easiest wins first. */
export function nextSteps(list: Activity[], steps: Step[], ctx: PersonContext): NextStep[] {
  const has = (k: ActivityKind) => list.some((a) => a.kind === k);
  const out: NextStep[] = [];
  const missing = PROFILE_PARTS.filter((p) => !ctx.profile.includes(p));
  if (missing.length) {
    out.push({ text: `Add ${PROFILE_LABELS[missing[0]]} to your team profile.`, points: POINTS.profile, path: '/team/me' });
  }
  if (!has('capture')) out.push({ text: 'Save a note from the shop: what you built or tried today.', points: POINTS.capture, path: '/' });
  if (!has('commit')) {
    out.push(
      ctx.hasGithub
        ? { text: 'Push a PARTY commit, like R(intake): what you changed.', points: POINTS.commit, path: null }
        : { text: 'Ask a mentor to add your GitHub username on the roster, so your commits count.', points: null, path: null },
    );
  }
  const stepIds = new Set(list.map((a) => a.stepId).filter(Boolean));
  const gap = steps.find((s) => !stepIds.has(s.id));
  if (gap && list.length) out.push({ text: `Try a ${gap.letter} entry: ${gap.name}.`, points: POINTS.capture, path: '/' });
  if (!has('measurement')) out.push({ text: 'Log a measurement: a time, a distance or a score.', points: POINTS.measurement, path: '/measure' });
  if (!has('task')) out.push({ text: 'Pick up a quest task and see it through.', points: POINTS.task, path: '/quests' });
  if (has('capture') && !has('published')) {
    out.push({ text: 'Check a note in PARTY form, so a mentor can put it on the team website.', points: POINTS.published, path: '/notebook' });
  }
  return out.slice(0, 3);
}

export interface KindCount {
  kind: ActivityKind;
  label: string;
  count: number;
  points: number;
}

export function kindCounts(list: Activity[]): KindCount[] {
  return (Object.keys(POINTS) as ActivityKind[])
    .map((kind) => {
      const count = list.filter((a) => a.kind === kind).length;
      return { kind, label: KIND_LABELS[kind], count, points: count * POINTS[kind] };
    })
    .filter((k) => k.count > 0);
}

export interface MyPoints {
  season: string;
  name: string;
  points: number;
  level: Level;
  kinds: KindCount[];
  bots: BotTotal[];
  badges: { id: string; name: string; how: string; earned: boolean }[];
  next: NextStep[];
}

export function myPoints(season: string, name: string, list: Activity[], steps: Step[], ctx: PersonContext): MyPoints {
  const points = pointsOf(list);
  const earned = new Set(earnedBadges(list, steps, ctx));
  return {
    season,
    name,
    points,
    level: levelFor(points),
    kinds: kindCounts(list),
    bots: byBot(list),
    badges: BADGES.map((b) => ({ ...b, earned: earned.has(b.id) })),
    next: nextSteps(list, steps, ctx),
  };
}

export interface TeamBot extends BotTotal {
  /** Who has points on this robot, in alphabetical order. No points next to names: it isn't a ranking. */
  contributors: string[];
}

export interface TeamPoints {
  season: string;
  points: number;
  bots: TeamBot[];
  /** Mentors only: everyone on the roster with their own total, alphabetical, to spot who needs a nudge. */
  people?: { name: string; points: number; level: string }[];
}

export function teamPoints(
  season: string,
  list: Activity[],
  people: { id: number; name: string; active: boolean }[],
  forMentor: boolean,
): TeamPoints {
  const names = new Map(people.map((p) => [p.id, p.name]));
  const active = new Set(people.filter((p) => p.active).map((p) => p.id));
  const bots = byBot(list).map((b) => ({
    ...b,
    contributors: [
      ...new Set(list.filter((a) => a.robotId === b.robotId && active.has(a.personId)).map((a) => names.get(a.personId) ?? '')),
    ]
      .filter(Boolean)
      .sort((x, y) => x.localeCompare(y)),
  }));
  const out: TeamPoints = { season, points: pointsOf(list), bots };
  if (forMentor) {
    out.people = people
      .filter((p) => p.active)
      .map((p) => {
        const points = pointsOf(list.filter((a) => a.personId === p.id));
        return { name: p.name, points, level: levelFor(points).name };
      })
      .sort((x, y) => x.name.localeCompare(y.name));
  }
  return out;
}

/** The website's view: team and robot totals with topics. No names, no people. */
export function publicPoints(season: string, list: Activity[]) {
  return { season, points: pointsOf(list), bots: byBot(list) };
}

// ---------------------------------------------------------------- matching work to people

export interface RosterRef {
  id: number;
  name: string;
  githubLogin: string | null;
}

/**
 * Who made a commit: the roster person whose GitHub username pushed it, else the one whose name matches the git
 * author name (the whole name, or its first word: "Zion C" is Zion). Null when nobody, or more than one, matches.
 */
export function commitPerson(author: string, login: string | null, roster: RosterRef[]): number | null {
  if (login) {
    const byLogin = roster.find((r) => r.githubLogin && r.githubLogin.toLowerCase() === login.toLowerCase());
    if (byLogin) return byLogin.id;
  }
  return namePerson(author, roster);
}

/** A roster person by name, ignoring case; also by the first word of the name. Null unless exactly one matches. */
export function namePerson(name: string | null, roster: RosterRef[]): number | null {
  const n = (name ?? '').trim().toLowerCase();
  if (!n) return null;
  const exact = roster.filter((r) => r.name.toLowerCase() === n);
  if (exact.length === 1) return exact[0].id;
  const first = n.split(/\s+/)[0];
  const byFirst = roster.filter((r) => r.name.toLowerCase() === first);
  return byFirst.length === 1 ? byFirst[0].id : null;
}
