/**
 * Robot ids. A robot can have aliases (shoptalk.config.json "aliases"): old ids that still mean it, so a
 * renamed robot keeps its printed QR labels and the captures waiting on phones.
 */
export type RobotRef = { id: string; aliases?: string[]; mirrors?: string };

/** The robot's current id for an id or alias, or null if no robot has it. */
export function resolveRobotId(id: string, robots: readonly RobotRef[]): string | null {
  return robots.find((r) => r.id === id || (r.aliases ?? []).includes(id))?.id ?? null;
}

/** True for a mentor bot: the code mirror of a team robot ("mirrors" in shoptalk.config.json). */
export const isMentorBot = (r: RobotRef) => Boolean(r.mirrors);

/** The team's own robots, in config order: shown first and largest. */
export const teamRobots = <T extends RobotRef>(robots: readonly T[]) => robots.filter((r) => !isMentorBot(r));

/** Mentor bots, in config order: shown after the team's robots, in the background. */
export const mentorRobots = <T extends RobotRef>(robots: readonly T[]) => robots.filter(isMentorBot);
