/** Seasons: everything in the notebook and on the website is filed under one. */
import type { ResolvedConfig } from './config/schema';

export interface Season {
  id: string; // e.g. "2026-2027"
  name: string; // e.g. "BIOBUZZ"
}

/** FTC and FRC seasons run September to August: 2027-03-10 is in 2026-2027. */
export function seasonIdForDate(date: string): string {
  const [y, m] = date.split('-').map(Number);
  const start = m >= 9 ? y : y - 1;
  return `${start}-${start + 1}`;
}

/** The configured season if the date falls in it, otherwise the season worked out from the date. */
export function seasonFor(config: Pick<ResolvedConfig, 'season'>, date: string): Season {
  const id = seasonIdForDate(date);
  if (config.season?.id === id) return config.season;
  return { id, name: id };
}
