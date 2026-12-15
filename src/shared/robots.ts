/**
 * Robot ids. A robot can have aliases (shoptalk.config.json "aliases"): old ids that still mean it, so a
 * renamed robot keeps its printed QR labels and the captures waiting on phones.
 */
export type RobotRef = { id: string; aliases?: string[] };

/** The robot's current id for an id or alias, or null if no robot has it. */
export function resolveRobotId(id: string, robots: readonly RobotRef[]): string | null {
  return robots.find((r) => r.id === id || (r.aliases ?? []).includes(id))?.id ?? null;
}
