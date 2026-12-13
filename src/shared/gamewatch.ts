/**
 * Game Watch: reads the game publisher's resources page (for FTC, ftc-resources.firstinspires.org/ftc/game),
 * where every document is listed as `<a href="...">Title</a> - Version TU13 (updated Dec 10, 2026)`, and
 * compares it with what was seen last time. Pure, so it is tested without the network.
 */

export interface GameItem {
  /** Path on the page's site, e.g. /ftc/game/manual-11. The item's identity. */
  path: string;
  url: string;
  title: string;
  /** The page's row label, e.g. "Manual Sections" or "Team Updates". */
  group: string;
  version: string;
  /** YYYY-MM-DD, or null when the page gives no date. */
  updated: string | null;
}

export interface GameChange {
  path: string;
  url: string;
  title: string;
  group: string;
  kind: 'new' | 'updated';
  oldVersion: string | null;
  newVersion: string;
  updated: string | null;
}

/** Fewer items than this means the page changed shape: report a failed check instead of a flood of changes. */
export const MIN_ITEMS = 5;

/** Rows that are noise for a team: unofficial translations, and links that only repeat another item. */
const SKIP_GROUPS = /translation/i;
const SKIP_PATHS = /\/(tu-latest|tu-combined|cm-html)$/;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "Dec 10, 2026" → "2026-12-10"; null if it doesn't read as a date. */
export function parseDate(text: string): string | null {
  const m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})$/.exec(text.trim());
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  if (!m || month < 0) return null;
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Every versioned item on the page, grouped by the table row it sits in. */
export function parseGamePage(html: string, pageUrl: string): GameItem[] {
  const items: GameItem[] = [];
  const seen = new Set<string>();
  for (const row of html.split(/<tr[\s>]/i).slice(1)) {
    const label = /<td[^>]*>([\s\S]*?)<\/td>/i.exec(row);
    const group = label ? decode(label[1]) : '';
    if (SKIP_GROUPS.test(group)) continue;
    const link = /<a\s[^>]*href="([^"]+)"[^>]*>((?:(?!<a[\s>])[\s\S])*?)<\/a>\s*-\s*Version\s+([^\n<(]+?)\s*(?:\(updated\s+([^)]+)\))?\s*(?:\n|<)/gi;
    for (const m of row.matchAll(link)) {
      const url = new URL(m[1], pageUrl);
      const path = url.pathname.replace(/\/$/, '');
      if (SKIP_PATHS.test(path) || seen.has(path)) continue;
      seen.add(path);
      items.push({ path, url: url.href, title: decode(m[2]), group, version: decode(m[3]), updated: m[4] ? parseDate(decode(m[4])) : null });
    }
  }
  return items;
}

/** What is new or changed since last time. A missing item is not a change: pages drop old links. */
export function diffGameItems(before: Pick<GameItem, 'path' | 'version' | 'updated'>[], now: GameItem[]): GameChange[] {
  const old = new Map(before.map((b) => [b.path, b]));
  const changes: GameChange[] = [];
  for (const n of now) {
    const o = old.get(n.path);
    if (o && o.version === n.version && o.updated === n.updated) continue;
    changes.push({
      path: n.path,
      url: n.url,
      title: n.title,
      group: n.group,
      kind: o ? 'updated' : 'new',
      oldVersion: o?.version ?? null,
      newVersion: n.version,
      updated: n.updated,
    });
  }
  return changes;
}

const day = (d: string | null) =>
  d ? ` (${new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })})` : '';

/** One line for people: "New: Team Update 14 (Dec 17, 2026)" / "Changed: Section 11: Game Rules (G), TU12 → TU13 (Dec 11, 2026)". */
export function describeChange(c: GameChange): string {
  if (c.kind === 'new') return `New: ${c.title}${day(c.updated)}`;
  const v = c.oldVersion === c.newVersion ? `${c.newVersion}, re-dated` : `${c.oldVersion} → ${c.newVersion}`;
  return `Changed: ${c.title}, ${v}${day(c.updated)}`;
}
