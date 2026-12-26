/**
 * Code commits as notebook entries (the "dev" side of each mechanism).
 *
 * A PARTY commit looks like:
 *   R(intake): widen roller gap to 4 cm
 *
 *   Problem: Pollen slipped out on fast turns.
 *   Did: changed the gap constant from 5 to 4 cm.
 *   Result: 9 of 10 intakes held.
 *   Next: field test.
 */
import { z } from 'zod';
import type { ResolvedConfig } from './config/schema';
import { sessionDate } from './capture';
import { seasonFor } from './season';
import { GITHUB_LOGIN } from './roster';

export const IncomingCommitSchema = z.object({
  sha: z.string().regex(/^[0-9a-f]{7,64}$/),
  message: z.string().min(1).max(20_000),
  author: z.string().trim().min(1).max(100),
  /**
   * The GitHub account that made the commit, when GitHub knows it (the push event's author.username). Anything that
   * isn't a plain username (github-actions[bot], some old accounts) is ignored, never a reason to refuse the batch.
   */
  login: z
    .string()
    .max(100)
    .nullish()
    .transform((v) => (v && GITHUB_LOGIN.test(v) ? v : null)),
  timestamp: z.iso.datetime({ offset: true }),
  url: z.url().optional(),
});
export const IngestSchema = z.object({
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  branch: z.string().min(1).max(255),
  commits: z.array(IncomingCommitSchema).max(500),
});
export type IncomingCommit = z.input<typeof IncomingCommitSchema>;

export type CommitSections = Partial<Record<'problem' | 'did' | 'result' | 'next' | 'rootCause', string>>;

export interface ParsedMessage {
  letter: string;
  area: string;
  summary: string;
  sections: CommitSections;
}

const SECTION_KEYS: Record<string, keyof CommitSections> = {
  problem: 'problem',
  did: 'did',
  result: 'result',
  next: 'next',
  'root cause': 'rootCause',
};

/** Not notebook entries: merges, reverts and fixups. Same rule as the commit hook. */
export const isHousekeeping = (message: string) => /^(Merge |Revert |fixup!|squash!)/.test(message);

/** Reads the PARTY header and the Problem/Did/Result/Next/Root cause lines. Null if it isn't a PARTY commit. */
export function parseMessage(message: string, letters: string[]): ParsedMessage | null {
  const lines = message.replace(/\r\n/g, '\n').split('\n');
  const m = /^([A-Z])\(([A-Za-z0-9/_-]+)\): (.+)$/.exec(lines[0].trim());
  if (!m || !letters.includes(m[1])) return null;

  const sections: CommitSections = {};
  let current: keyof CommitSections | null = null;
  for (const raw of lines.slice(1)) {
    const line = raw.trimEnd();
    if (/^Co-Authored-By:/i.test(line)) break;
    const head = /^(Problem|Did|Result|Next|Root cause):\s*(.*)$/i.exec(line);
    if (head) {
      current = SECTION_KEYS[head[1].toLowerCase()];
      sections[current] = head[2].trim();
    } else if (current && line.trim()) {
      sections[current] = `${sections[current]} ${line.trim()}`.trim(); // wrapped line continues the section
    } else if (!line.trim()) {
      current = null;
    }
  }
  for (const k of Object.keys(sections) as (keyof CommitSections)[]) if (!sections[k]) delete sections[k];
  return { letter: m[1], area: m[2].toLowerCase(), summary: m[3].trim(), sections };
}

/** "*" matches inside one branch segment, "**" matches across segments. */
function globToRegex(glob: string): RegExp {
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  return new RegExp('^' + esc.replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*') + '$');
}

/** The robot a branch belongs to, or null for shared branches like main. */
export function robotForBranch(branch: string, config: ResolvedConfig, branchRobots: Record<string, string> = {}): string | null {
  for (const [glob, robot] of Object.entries(branchRobots)) if (globToRegex(glob).test(branch)) return robot;
  const m = /^bots\/([^/]+)\//.exec(branch);
  return m && config.robots.some((r) => r.id === m[1]) ? m[1] : null;
}

/** The subsystem a commit scope names, by id or alias. "intake/rollers" counts as intake. */
export function subsystemForArea(area: string, config: ResolvedConfig): string | null {
  const word = area.split('/')[0];
  return config.subsystems.find((s) => s.id === word || s.aliases.includes(word))?.id ?? null;
}

export type CommitRow = {
  sha: string;
  repo: string;
  branch: string;
  robot_id: string | null;
  subsystem_id: string | null;
  area: string;
  step_id: string;
  summary: string;
  sections: string;
  author: string;
  login: string | null;
  committed_at: string;
  session_date: string;
  season: string;
  url: string | null;
};

export type CommitResult = { ok: true; row: CommitRow } | { ok: false; sha: string; reason: string };

/** One pushed commit → a database row, or the reason it is not a notebook entry. */
export function commitToRow(c: IncomingCommit, repo: string, branch: string, config: ResolvedConfig, branchRobots: Record<string, string> = {}): CommitResult {
  if (isHousekeeping(c.message)) return { ok: false, sha: c.sha, reason: 'merge, revert or fixup' };
  const steps = config.process.steps;
  const parsed = parseMessage(c.message, steps.map((s) => s.letter));
  if (!parsed) return { ok: false, sha: c.sha, reason: 'not a PARTY commit' };
  const robot = robotForBranch(branch, config, branchRobots);
  const subsystem = subsystemForArea(parsed.area, config);
  const date = sessionDate(c.timestamp, config.team.timezone);
  return {
    ok: true,
    row: {
      sha: c.sha,
      repo,
      branch,
      robot_id: robot,
      subsystem_id: subsystem && isOnRobot(subsystem, robot, config) ? subsystem : null,
      area: parsed.area,
      step_id: steps.find((s) => s.letter === parsed.letter)!.id,
      summary: parsed.summary,
      sections: JSON.stringify(parsed.sections),
      author: c.author,
      login: c.login ?? null,
      committed_at: c.timestamp,
      session_date: date,
      season: seasonFor(config, date).id,
      url: c.url ?? null,
    },
  };
}

function isOnRobot(subsystem: string, robot: string | null, config: ResolvedConfig) {
  const s = config.subsystems.find((x) => x.id === subsystem);
  return !robot || !s?.robots || s.robots.includes(robot);
}
