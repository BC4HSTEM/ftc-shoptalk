/**
 * FLL Challenge Updates watch: FIRST posts rule clarifications for the robot game as one PDF, "Challenge Updates
 * (updated M/D/YY)", on the Challenge resources page. Hourly, while any active team is an FLL team, we read that
 * link and keep the newest in team_values (program-wide, under the home team). FLL Home screens show it, marked
 * new for three weeks after it changes. Nothing is sent anywhere.
 */
export const FLL_RESOURCES = 'https://www.firstinspires.org/resource-library/fll/challenge/challenge-and-resources';
const KEY = 'fll_challenge_updates';
const NEW_FOR_MS = 21 * 24 * 3600 * 1000;

export interface ChallengeUpdates {
  url: string;
  updated: string;
  changedAt: string;
  checkedAt: string;
}

type Env = { DB: D1Database };

/** The Challenge Updates link on FIRST's page: its PDF and "updated" date, or null if the page changed shape. */
export function findUpdates(html: string, base = FLL_RESOURCES): { url: string; updated: string } | null {
  const m = /<a\s[^>]*href="([^"]+)"[^>]*>\s*Challenge Updates\s*\(updated\s*([^)<]+)\)\s*<\/a>/i.exec(html);
  if (!m) return null;
  const url = new URL(m[1].replace(/&amp;/g, '&'), base);
  if (url.protocol !== 'https:') return null;
  return { url: url.toString(), updated: m[2].trim() };
}

export async function readUpdates(db: D1Database): Promise<ChallengeUpdates | null> {
  const row = await db.prepare("SELECT value FROM team_values WHERE team_id = 'home' AND key = ?").bind(KEY).first<{ value: string }>();
  if (!row) return null;
  try {
    return JSON.parse(row.value) as ChallengeUpdates;
  } catch {
    return null;
  }
}

/** What an FLL Home screen shows: the link, and whether it changed lately. */
export function forScreen(u: ChallengeUpdates | null, now = new Date()) {
  return u ? { url: u.url, updated: u.updated, isNew: now.getTime() - Date.parse(u.changedAt) < NEW_FOR_MS } : null;
}

export async function checkFllUpdates(env: Env, fetcher: typeof fetch = fetch, now = new Date()) {
  let html: string;
  try {
    const res = await fetcher(FLL_RESOURCES, { headers: { 'user-agent': 'ShopTalk FLL Challenge Updates watch' } });
    if (!res.ok) return { ok: false as const, error: `FIRST's page answered ${res.status}` };
    html = await res.text();
  } catch (e) {
    return { ok: false as const, error: `FIRST's page could not be read (${e instanceof Error ? e.message : e})` };
  }
  const found = findUpdates(html);
  if (!found) return { ok: false as const, error: 'No Challenge Updates link on the page' };
  const before = await readUpdates(env.DB);
  const changed = !before || before.url !== found.url || before.updated !== found.updated;
  const at = now.toISOString();
  const next: ChallengeUpdates = { ...found, changedAt: changed ? at : before!.changedAt, checkedAt: at };
  await env.DB.prepare(
    "INSERT INTO team_values (team_id, key, value) VALUES ('home', ?, ?) ON CONFLICT (team_id, key) DO UPDATE SET value = excluded.value",
  )
    .bind(KEY, JSON.stringify(next))
    .run();
  return { ok: true as const, changed, ...next };
}
