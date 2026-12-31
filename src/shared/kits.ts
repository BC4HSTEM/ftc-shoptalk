/**
 * Team kits and the team editor's form (docs/teams.md).
 *
 * Mentors never edit JSON. The team editor shows a short form (name, number, colours, robots, topics, AI drafts);
 * this file turns it into a full team config, starting from the team's kit, and reads a config back into the form.
 * Anything the form doesn't show is kept as it was.
 */
import { z } from 'zod';
import type { TeamConfig } from './config/schema';

export const KITS = ['FTC', 'FLL'] as const;
export type Kit = (typeof KITS)[number];

export const KIT_LABELS: Record<Kit, string> = {
  FTC: 'FIRST Tech Challenge',
  FLL: 'FIRST LEGO League Challenge',
};

/** FLL Challenge robot-game missions M01–M15 for each season, from the season's building instructions. */
export const FLL_MISSION_NAMES: Record<string, string[]> = {
  '2026-2027': [
    'Drone Survey', 'Exploding Seeds', 'Flip the Rock', 'Lucky Leaves', 'Reaching Roots', 'Leafcutter Frenzy',
    'Humongous Fungus', 'Tangled', 'Research Platform', 'Fragile Microhabitats', 'Window to the Past', 'Forest Elder',
    'Keystone Species', 'Seeds of Renewal', 'Biocentric Architecture',
  ],
};

/** Each program's season names (FIRST's game titles), so a new team starts with the right one. */
export const SEASON_NAMES: Record<Kit, Record<string, string>> = {
  FTC: { '2026-2027': 'BIOBUZZ' },
  FLL: { '2026-2027': 'BIOGLOW' },
};

/** What the kit calls the parts a note is filed under, for the editor and the capture screen. */
export const KIT_WORDS: Record<Kit, { robots: string; robot: string; topics: string; topic: string }> = {
  FTC: { robots: 'Robots', robot: 'Robot', topics: 'Subsystems', topic: 'Subsystem' },
  FLL: { robots: 'Notebooks', robot: 'Notebook', topics: 'Attachments and topics', topic: 'Attachment or topic' },
};

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Pick a colour');
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'Use lowercase letters, numbers and dashes');
const label = z.string().trim().min(1, 'Type a name').max(40, 'Keep it to 40 characters');

/** The team editor's form. */
export const TeamFormSchema = z.object({
  name: label,
  number: z.string().trim().max(10).regex(/^\d*$/, 'Team numbers are digits').default(''),
  kit: z.enum(KITS),
  timezone: z.string().min(3).default('America/New_York'),
  colors: z.object({ primary: hex, accent: hex }),
  season: z.object({ id: z.string().regex(/^\d{4}-\d{4}$/, 'Use years like 2026-2027'), name: label }),
  robots: z.array(z.object({ id: slug, name: label, color: hex })).min(1, 'Add at least one').max(8),
  topics: z.array(z.object({ id: slug, name: label })).max(40),
  /** FLL Challenge: the season's robot-game missions, typed from the Robot Game Rulebook. */
  missions: z
    .array(z.object({ id: slug, code: z.string().trim().min(1, 'Type the mission number, e.g. M03').max(8), name: label, points: z.number().int().min(0).max(500).nullable() }))
    .max(30)
    .default([]),
  /** AI drafts of PARTY notes and the practice listener. Parents have approved; consent is ticked per student. */
  aiDrafts: z.boolean().default(true),
});
export type TeamForm = z.infer<typeof TeamFormSchema>;

/** "Lift arm" → "lift-arm". */
export const slugFrom = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'item';

/** A new team's starting form for a kit: names to change, nothing to fill in before it works. */
export function starterForm(kit: Kit, name: string, season: { id: string; name: string }): TeamForm {
  const colors = { primary: '#4DB583', accent: '#F9A773' };
  if (kit === 'FLL') {
    return {
      name,
      number: '',
      kit,
      timezone: 'America/New_York',
      colors,
      season,
      robots: [
        { id: 'robot', name: 'Robot', color: '#3ddc97' },
        { id: 'innovation', name: 'Innovation Project', color: '#7aa7ff' },
        { id: 'core-values', name: 'Core Values', color: '#ffb347' },
      ],
      topics: [
        { id: 'drive-base', name: 'Drive base' },
        { id: 'attachments', name: 'Attachments' },
        { id: 'code', name: 'Code (SPIKE)' },
        { id: 'missions', name: 'Missions and runs' },
        { id: 'research', name: 'Research and experts' },
        { id: 'teamwork', name: 'Teamwork and outreach' },
      ],
      // The season's mission names; a mentor types each mission's most points from the Robot Game Rulebook.
      missions: Array.from({ length: 15 }, (_, i) => {
        const n = String(i + 1).padStart(2, '0');
        return { id: `m${n}`, code: `M${n}`, name: FLL_MISSION_NAMES[season.id]?.[i] ?? `Mission ${i + 1}`, points: null };
      }),
      aiDrafts: true,
    };
  }
  return {
    name,
    number: '',
    kit,
    timezone: 'America/New_York',
    colors,
    season,
    robots: [{ id: 'robot', name: 'Robot', color: '#3ddc97' }],
    topics: [
      { id: 'drivetrain', name: 'Drivetrain' },
      { id: 'intake', name: 'Intake' },
      { id: 'autonomous', name: 'Autonomous' },
      { id: 'software', name: 'Software' },
      { id: 'strategy', name: 'Strategy' },
    ],
    missions: [],
    aiDrafts: true,
  };
}

/**
 * The team config for a form. `before` is the team's current config (raw JSON as stored), so settings the form
 * doesn't show are kept; a robot or topic keeps its other settings (aliases, mirrors) when its id stays the same.
 */
export function configFromForm(form: TeamForm, before?: Partial<TeamConfig> | null): TeamConfig {
  const b = (before ?? {}) as Record<string, any>;
  const keepById = <T extends { id: string }>(list: T[], old: unknown) =>
    list.map((x) => ({ ...((Array.isArray(old) ? old : []).find((o: { id?: string }) => o?.id === x.id) ?? {}), ...x }));
  const summarizer = form.aiDrafts ? { type: 'workers-ai' as const, model: '@cf/openai/gpt-oss-120b' } : { type: 'none' as const };
  return {
    ...b,
    team: {
      ...(b.team ?? {}),
      name: form.name,
      ...(form.number ? { number: form.number } : { number: undefined }),
      program: form.kit,
      timezone: form.timezone,
      colors: form.colors,
    },
    season: form.season,
    process: b.process ?? 'party',
    robots: keepById(form.robots, b.robots),
    subsystems: keepById(form.topics, b.subsystems),
    missions: form.missions,
    privacy: { ...(b.privacy ?? { audioRetentionHours: 0, photoRetentionDays: 365 }), cloudAiAllowed: form.aiDrafts },
    plugins: {
      ...(b.plugins ?? {}),
      // Every team joins with the program's join code; the code itself is a Worker secret, never stored here.
      auth: b.plugins?.auth ?? [{ type: 'join-code' }],
      summarizer,
      // GitHub stays with the teams that set it up in shoptalk.config.json.
      sources: b.plugins?.sources ?? [],
      deliveries: b.plugins?.deliveries ?? [{ type: 'markdown' }],
    },
  } as TeamConfig;
}

/** The form for a team's current config. */
export function formFromConfig(c: TeamConfig & { process: unknown }): TeamForm {
  const kit: Kit = c.team.program === 'FLL' ? 'FLL' : 'FTC';
  return {
    name: c.team.name,
    number: c.team.number ?? '',
    kit,
    timezone: c.team.timezone,
    colors: c.team.colors ?? { primary: '#4DB583', accent: '#F9A773' },
    season: c.season ?? { id: '2026-2027', name: 'Season' },
    robots: c.robots.map((r) => ({ id: r.id, name: r.name, color: r.color })),
    topics: c.subsystems.map((s) => ({ id: s.id, name: s.name })),
    missions: (c.missions ?? []).map((m) => ({ id: m.id, code: m.code, name: m.name, points: m.points ?? null })),
    aiDrafts: c.privacy.cloudAiAllowed && c.plugins.summarizer.type !== 'none',
  };
}
