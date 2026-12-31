/** Teams in one ShopTalk (docs/teams.md), shared by the Worker and the app. */
import { z } from 'zod';

/** The team set up in shoptalk.config.json. */
export const HOME_TEAM = 'home';

/** A team id: lowercase letters, digits and dashes, 2–40 characters, e.g. "fll-glow-getters". Used in links. */
export const TEAM_ID = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const TeamIdSchema = z.string().trim().toLowerCase().regex(TEAM_ID, 'Use lowercase letters, digits and dashes, e.g. "fll-glow-getters"');

/** What anyone may see of a team: the team picker on a new device, and the website. */
export interface TeamSummary {
  id: string;
  name: string;
  number: string | null;
  program: string;
  colors: { primary: string; accent: string } | null;
  /** Address of the team's logo, or null. */
  logo: string | null;
}

/** "Partytime ^s" → "partytime-s": a starting id for a new team, from its name. */
export function teamIdFrom(name: string): string {
  const s = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return s.length >= 2 ? s : `team-${s || 'new'}`;
}
