/**
 * Teams: one ShopTalk holds every team in a program (docs/teams.md).
 *
 * The team set up in shoptalk.config.json is "home". Every other team's settings are a JSON team config stored in the
 * teams table, written by the team editor and checked with the same rules as the file. A request works on one team:
 * the team its device joined, or for open pages the `team` in the link.
 */
import { loadConfig, ConfigError } from '../shared/config/load';
import type { ResolvedConfig } from '../shared/config/schema';
import { HOME_TEAM, type TeamSummary } from '../shared/teams';

export interface Team {
  id: string;
  name: string;
  program: string;
  config: ResolvedConfig;
  hasLogo: boolean;
  /** Changes with every logo upload, so a new logo gets a new address and no browser keeps showing the old one. */
  logoVersion: string | null;
  active: boolean;
}

interface Row {
  id: string;
  name: string;
  program: string;
  config: string | null;
  logo_key: string | null;
  active: number;
}

/** Teams read in the last few seconds, per Worker instance, so most requests don't read the teams table. */
const CACHE_MS = 15_000;
let cache: { at: number; teams: Map<string, Team> } | null = null;

/** Forget cached teams, after the team editor saves (this instance; others catch up within CACHE_MS). */
export function forgetTeams() {
  cache = null;
}

function toTeam(r: Row, home: ResolvedConfig): Team | null {
  let config: ResolvedConfig;
  if (r.id === HOME_TEAM) config = home;
  else {
    try {
      config = loadConfig(JSON.parse(r.config ?? 'null'));
    } catch (e) {
      // A team whose stored settings no longer pass the checks is left out rather than breaking every team.
      console.error(`team ${r.id}: ${e instanceof ConfigError ? e.problems.join('; ') : String(e)}`);
      return null;
    }
  }
  return {
    id: r.id,
    name: r.id === HOME_TEAM ? home.team.name : r.name,
    program: r.id === HOME_TEAM ? home.team.program : r.program,
    config,
    hasLogo: Boolean(r.logo_key),
    logoVersion: logoVersion(r.logo_key),
    active: r.active === 1,
  };
}

/** Every team, active or not, keyed by id. */
export async function allTeams(db: D1Database, home: ResolvedConfig): Promise<Map<string, Team>> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.teams;
  const { results } = await db.prepare('SELECT id, name, program, config, logo_key, active FROM teams ORDER BY id').all<Row>();
  const teams = new Map<string, Team>();
  for (const r of results) {
    const t = toTeam(r, home);
    if (t) teams.set(t.id, t);
  }
  // Before the teams migration runs, or if the home row is missing, home still works.
  if (!teams.has(HOME_TEAM)) teams.set(HOME_TEAM, { id: HOME_TEAM, name: home.team.name, program: home.team.program, config: home, hasLogo: false, logoVersion: null, active: true });
  cache = { at: Date.now(), teams };
  return teams;
}

export async function teamById(db: D1Database, home: ResolvedConfig, id: string | null | undefined): Promise<Team | null> {
  return (await allTeams(db, home)).get(id || HOME_TEAM) ?? null;
}

/** The home team's logo until one is uploaded: Partytime ^s's carrot (public/partytime-logo.png, from the team website). */
export const HOME_LOGO = '/partytime-logo.png';

/** What anyone may see of a team: for the team picker and the website. */
export const summary = (t: Team): TeamSummary => ({
  id: t.id,
  name: t.name,
  number: t.config.team.number ?? null,
  program: t.program,
  colors: t.config.team.colors ?? null,
  logo: t.hasLogo
    ? `/api/teams/${t.id}/logo${t.logoVersion ? `?v=${encodeURIComponent(t.logoVersion)}` : ''}`
    : t.id === HOME_TEAM
      ? HOME_LOGO
      : null,
});

/** The stored logo's file name ("logo-1767225600000.png"): a new one for every upload. */
export function logoVersion(key: string | null): string | null {
  return key ? (key.split('/').pop() ?? null) : null;
}
