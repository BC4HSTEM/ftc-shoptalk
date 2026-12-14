/** Game Watch on the server: the hourly check, what it saves, and the alerts it sends. */
import type { ResolvedConfig } from '../shared/config/schema';
import { describeChange, diffGameItems, MIN_ITEMS, parseGamePage, type GameChange, type GameItem } from '../shared/gamewatch';

export interface GameCheckResult {
  ok: boolean;
  error?: string;
  /** True on the very first check: everything was saved as the starting point, and nothing counts as new. */
  baseline?: boolean;
  changes: GameChange[];
  alerted: string[];
}

type Env = { DB: D1Database; [secret: string]: unknown };

const USER_AGENT = 'ShopTalk-GameWatch/1.0 (FTC team engineering notebook; checks hourly)';

/** Reads the page, saves what changed, and sends alerts. Never throws: failures are saved and returned. */
export async function checkGame(env: Env, config: ResolvedConfig, fetcher: typeof fetch = fetch, now = new Date()): Promise<GameCheckResult> {
  if (!config.gameWatch) return { ok: false, error: 'gameWatch is not set in shoptalk.config.json', changes: [], alerted: [] };
  const at = now.toISOString();
  const saveState = (ok: boolean, error: string | null, count: number) =>
    env.DB.prepare(
      `INSERT INTO game_watch_state (id, checked_at, ok, error, item_count) VALUES (1, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET checked_at = excluded.checked_at, ok = excluded.ok, error = excluded.error, item_count = excluded.item_count`,
    )
      .bind(at, ok ? 1 : 0, error, count)
      .run();

  let items: GameItem[];
  try {
    const res = await fetcher(config.gameWatch.url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`the page answered ${res.status}`);
    items = parseGamePage(await res.text(), config.gameWatch.url);
  } catch (e) {
    const error = `Could not read ${config.gameWatch.url}: ${e instanceof Error ? e.message : String(e)}`;
    await saveState(false, error, 0);
    return { ok: false, error, changes: [], alerted: [] };
  }
  if (items.length < MIN_ITEMS) {
    const error = `Found only ${items.length} documents on the page; its layout may have changed. Nothing was marked as changed.`;
    await saveState(false, error, items.length);
    return { ok: false, error, changes: [], alerted: [] };
  }

  const { results: before } = await env.DB.prepare(`SELECT path, version, updated FROM game_items`).all<{ path: string; version: string; updated: string | null }>();
  const baseline = before.length === 0;
  const changes = baseline ? [] : diffGameItems(before, items);
  const upsert = env.DB.prepare(
    `INSERT INTO game_items (path, url, title, grp, version, updated, first_seen) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (path) DO UPDATE SET url = excluded.url, title = excluded.title, grp = excluded.grp, version = excluded.version, updated = excluded.updated`,
  );
  const record = env.DB.prepare(
    `INSERT INTO game_changes (path, url, title, grp, kind, old_version, new_version, updated, found_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  await env.DB.batch([
    ...items.map((i) => upsert.bind(i.path, i.url, i.title, i.group, i.version, i.updated, at)),
    ...changes.map((c) => record.bind(c.path, c.url, c.title, c.group, c.kind, c.oldVersion, c.newVersion, c.updated, at)),
  ]);
  await saveState(true, null, items.length);
  const alerted = changes.length ? await sendAlerts(env, config, changes, fetcher) : [];
  return { ok: true, baseline, changes, alerted };
}

/** Posts to every Discord or Slack delivery whose webhook secret is set. Returns where it went. */
async function sendAlerts(env: Env, config: ResolvedConfig, changes: GameChange[], fetcher: typeof fetch): Promise<string[]> {
  const lines = changes.map((c) => `• ${describeChange(c)} — ${c.url}`);
  const text = `📣 ${config.team.name} Game Watch: the game manual or team updates changed.\n${lines.join('\n')}`;
  const sent: string[] = [];
  for (const d of config.plugins.deliveries) {
    if (d.type !== 'discord' && d.type !== 'slack') continue;
    const url = env[d.webhookSecret];
    if (typeof url !== 'string' || !url) continue;
    try {
      const body = d.type === 'discord' ? { content: text.slice(0, 2000), allowed_mentions: { parse: [] } } : { text };
      const res = await fetcher(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
      if (res.ok) sent.push(d.type);
    } catch {
      // An alert that fails is not retried; the banner in the app still shows the change.
    }
  }
  return sent;
}
