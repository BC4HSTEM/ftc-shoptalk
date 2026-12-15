/**
 * Robot profiles from the season repo (robot-profiles/<robot>.json, written by the Robot Workbench).
 * ShopTalk reads them for each robot's mechanism list and its "Mechanism details" pages, so the build
 * facts in the notebook match what the code and simulator use.
 */
import { z } from 'zod';
import type { ResolvedConfig } from './config/schema';

export const ProfileIngestSchema = z.object({
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  branch: z.string().min(1).max(255),
  sha: z.string().regex(/^[0-9a-f]{7,64}$/).optional(),
  profiles: z.array(z.object({ robotId: z.string().min(1), profile: z.record(z.string(), z.unknown()) })).max(20),
});

/**
 * How much a branch's copy of a robot's profile is trusted: that robot's own main wins, then its other branches,
 * then main. branchRobot is the robot the branch belongs to (robotForBranch); without it, bots/<robot>/... decides.
 * So with branchRobots { "bots/mentors/green/**": "mentors-green" }, bots/mentors/green/main is mentors-green's main.
 */
export function profileTrust(branch: string, robotId: string, branchRobot?: string | null): number {
  const owner = branchRobot !== undefined ? branchRobot : (/^bots\/([^/]+)\//.exec(branch)?.[1] ?? null);
  if (owner === robotId) return /^bots\/(?:[^/]+\/)*main$/.test(branch) && !branch.includes('/feature/') ? 3 : 2;
  if (branch === 'main') return 1;
  return 0;
}

export interface MechanismDetail {
  /** Hardware name in the Driver Hub configuration and TeamCode, e.g. "windMill". */
  name: string;
  /** Workbench type, e.g. motor, flywheel, crservo, servo, led, drivetrain, localizer. */
  type: string;
  /** The ShopTalk subsystem it belongs to, or null if none matches. */
  subsystemId: string | null;
  /** Label → value facts for the notebook, e.g. ["Motor", "Gobilda192"]. */
  facts: [string, string][];
  notes?: string;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** camelCase or snake_case key → "Sentence case" label. */
const label = (key: string) => {
  const words = key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase();
  return words
    .replace(/\bmm\b/g, '(mm)')
    .replace(/\bin\b$/, '(in)')
    .replace(/\bg\b$/, '(g)')
    .replace(/\bdeg\b/g, '(°)')
    .replace(/^./, (c) => c.toUpperCase());
};

const show = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000);
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'string') return v;
  return null;
};

/** Flattens a mechanism's settings into facts, one level of nesting deep ("Flywheel gear ratio"). */
function factsOf(m: Obj, skip: string[]): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(m)) {
    if (skip.includes(k)) continue;
    if (isObj(v)) {
      for (const [k2, v2] of Object.entries(v)) {
        const s = show(v2);
        if (s !== null) out.push([`${label(k)}: ${label(k2).toLowerCase()}`, s]);
      }
    } else {
      const s = show(v);
      if (s !== null) out.push([label(k), s]);
    }
  }
  return out;
}

function subsystemFor(name: string, roles: Record<string, string>, config: ResolvedConfig): string | null {
  const word = name.toLowerCase();
  const byName = config.subsystems.find((s) => s.id === word || s.aliases.includes(word));
  if (byName) return byName.id;
  // The profile's balls section names which mechanism does each job, e.g. "feeder": "windMill".
  const role = Object.entries(roles).find(([, mech]) => mech === name)?.[0];
  return role ? (config.subsystems.find((s) => s.id === role || s.aliases.includes(role))?.id ?? null) : null;
}

/** Every mechanism in a profile, with its subsystem and facts. */
export function mechanismsFromProfile(profile: Obj, config: ResolvedConfig): MechanismDetail[] {
  const out: MechanismDetail[] = [];
  const balls = isObj(profile.balls) ? profile.balls : {};
  const roles: Record<string, string> = {};
  for (const role of ['intake', 'feeder', 'launcher', 'gate']) if (typeof balls[role] === 'string') roles[role === 'gate' ? 'pusher' : role] = balls[role] as string;

  if (isObj(profile.drivetrain)) {
    const d = profile.drivetrain;
    const facts = factsOf(d, ['motors', 'type']);
    if (isObj(d.motors)) facts.push(['Motor names', Object.values(d.motors).map(String).join(', ')]);
    out.push({ name: 'drivetrain', type: String(d.type ?? 'drivetrain'), subsystemId: subsystemFor('drivetrain', roles, config), facts });
  }
  if (isObj(profile.localizer)) {
    const l = profile.localizer;
    out.push({ name: String(l.name ?? 'localizer'), type: 'localizer', subsystemId: subsystemFor('drivetrain', roles, config), facts: factsOf(l, ['name']) });
  }
  for (const m of Array.isArray(profile.mechanisms) ? profile.mechanisms : []) {
    if (!isObj(m) || typeof m.name !== 'string') continue;
    out.push({
      name: m.name,
      type: String(m.type ?? 'mechanism'),
      subsystemId: subsystemFor(m.name, roles, config),
      facts: factsOf(m, ['name', 'type', 'notes']),
      notes: typeof m.notes === 'string' ? m.notes : undefined,
    });
  }
  if (Object.keys(balls).length) {
    out.push({ name: 'game pieces', type: 'balls', subsystemId: null, facts: factsOf(balls, []) });
  }
  return out;
}
