/**
 * ShopTalk team configuration.
 *
 * Everything team-specific lives in `shoptalk.config.json`:
 * - the design-process acronym and its steps
 * - robots and subsystems
 * - timers and privacy settings
 * - which plug-ins are enabled
 *
 * Forking teams edit that file. They don't edit code.
 *
 * Secrets (API keys, webhook URLs) are NEVER in this file. Plug-ins refer to them by the
 * name of a Worker secret (e.g. "DISCORD_WEBHOOK_URL"), and you set the value with
 * `npx wrangler secret put DISCORD_WEBHOOK_URL`.
 */
import { z } from 'zod';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a 6-digit hex color like #ff8a3d');
const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Use lowercase letters, numbers and dashes (e.g. "green-bot")');
/** Name of a Worker secret, e.g. DISCORD_WEBHOOK_URL. Never the secret value itself. */
const secretName = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]*$/, 'Give the NAME of a Worker secret (e.g. DISCORD_WEBHOOK_URL), not the value');
/** A git branch folder, e.g. "bots/green" or "bots/mentors/green". */
const branchFolder = z
  .string()
  .regex(/^[A-Za-z0-9._{}-]+(\/[A-Za-z0-9._{}-]+)*$/, 'A branch folder like "bots/green": letters, numbers, dots, dashes, separated by /')
  .refine((s) => !s.split('/').some((p) => p === '..' || p.endsWith('.lock')), 'Not a valid git branch folder');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 16:30');

// ---------------------------------------------------------------- design process (e.g. PARTY)

export const PromptSchema = z.object({
  id,
  label: z.string().min(1),
  /** Shown under the record button to coach the builder. */
  hint: z.string().optional(),
  required: z.boolean().default(false),
});

export const StepSchema = z.object({
  /** Unique id, e.g. "pinpoint". Used in commit prefixes, links and stored data. */
  id,
  /** The letter shown in the acronym tile, e.g. "P". Letters may repeat (Ask-Imagine-…-Improve). */
  letter: z.string().regex(/^[A-Z0-9]$/, 'A step letter is one capital letter or digit'),
  name: z.string().min(1),
  color: hexColor,
  description: z.string().min(1),
  /** What the summarizer organizes each capture into for this step. */
  prompts: z.array(PromptSchema).min(1),
});

export const RootCauseSchema = z.object({
  /** e.g. "5 Whys" */
  label: z.string().min(1),
  /** Id of the step where the root-cause exercise appears (e.g. "ask-why"). */
  step: id,
  whyCount: z.number().int().min(2).max(10).default(5),
});

export const ProcessSchema = z
  .object({
    title: z.string().min(1),
    tagline: z.string().optional(),
    /** Label on the arrow that loops the last step back to the first. */
    loopLabel: z.string().default('ITERATE'),
    steps: z.array(StepSchema).min(2).max(10),
    rootCause: RootCauseSchema.optional(),
  })
  .superRefine((p, ctx) => {
    const keys = p.steps.map((s) => s.id);
    const dup = keys.find((k, i) => keys.indexOf(k) !== i);
    if (dup) ctx.addIssue({ code: 'custom', path: ['steps'], message: `Step id "${dup}" is used twice` });
    if (p.rootCause && !keys.includes(p.rootCause.step)) {
      ctx.addIssue({
        code: 'custom',
        path: ['rootCause', 'step'],
        message: `rootCause.step "${p.rootCause.step}" is not one of the steps (${keys.join(', ')})`,
      });
    }
  });

// ---------------------------------------------------------------- plug-ins

export const AuthPluginSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('google'),
    /** Only accounts in these Google Workspace domains can sign in. */
    allowedDomains: z.array(z.string().min(3)).min(1),
    clientIdSecret: secretName.default('GOOGLE_CLIENT_ID'),
  }),
  z.object({
    type: z.literal('join-code'),
    /** Builders type the code, then pick their name from the roster. */
    codeSecret: secretName.default('JOIN_CODE'),
    /** Mentors type this PIN on a joined phone to open the admin pages (roster, QR labels). */
    mentorPinSecret: secretName.default('MENTOR_PIN'),
    /** Former team members type this once at /alumni/me to add themselves, then set their own PIN (docs/alumni.md). */
    alumniCodeSecret: secretName.default('ALUMNI_CODE'),
  }),
  z.object({ type: z.literal('band'), clientIdSecret: secretName.default('BAND_CLIENT_ID') }),
]);

export const TranscriberPluginSchema = z.discriminatedUnion('type', [
  /** Whisper running inside the phone's browser: free, and audio never leaves the device. */
  z.object({ type: z.literal('browser-whisper'), model: z.string().default('whisper-base.en') }),
  z.object({ type: z.literal('openai'), model: z.string().default('whisper-1'), apiKeySecret: secretName.default('OPENAI_API_KEY') }),
  z.object({ type: z.literal('groq'), model: z.string().default('whisper-large-v3-turbo'), apiKeySecret: secretName.default('GROQ_API_KEY') }),
]);

export const SummarizerPluginSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  /**
   * Cloudflare Workers AI, on the same account that hosts ShopTalk: no extra key or vendor, with a free daily
   * allowance. Drafts a design-process entry from each capture's words; students check it.
   */
  z.object({ type: z.literal('workers-ai'), model: z.string().default('@cf/openai/gpt-oss-120b') }),
  z.object({ type: z.literal('anthropic'), model: z.string().default('claude-haiku-5-5'), apiKeySecret: secretName.default('ANTHROPIC_API_KEY') }),
  z.object({ type: z.literal('openai'), model: z.string(), apiKeySecret: secretName.default('OPENAI_API_KEY') }),
]);

export const SourcePluginSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('github'),
    /** owner/name */
    repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
    /** Branch globs to read commits from. */
    branches: z.array(z.string()).default(['main', 'bots/**']),
    /**
     * Which robot a branch belongs to, e.g. { "bots/green/**": "green" }. Without a match, a branch named
     * bots/<robot id>/... belongs to that robot, and any other branch is shared (no robot).
     */
    branchRobots: z.record(z.string(), id).default({}),
    /** Only for polling GitHub (not needed when a GitHub Action pushes commits). */
    tokenSecret: secretName.default('GITHUB_TOKEN'),
    /** Shared secret the GitHub Action sends to POST /api/ingest/commits. */
    ingestTokenSecret: secretName.default('INGEST_TOKEN'),
  }),
]);

export const DeliveryPluginSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('google-docs'),
    documentId: z.string().min(10),
    /** Robot id → Google Doc tab id. Robots without a tab go to defaultTabId. */
    robotTabs: z.record(id, z.string()).default({}),
    defaultTabId: z.string().optional(),
    serviceAccountSecret: secretName.default('GOOGLE_SERVICE_ACCOUNT'),
  }),
  z.object({ type: z.literal('discord'), webhookSecret: secretName.default('DISCORD_WEBHOOK_URL') }),
  z.object({ type: z.literal('slack'), webhookSecret: secretName.default('SLACK_WEBHOOK_URL') }),
  z.object({ type: z.literal('band'), bandKeySecret: secretName.default('BAND_KEY'), tokenSecret: secretName.default('BAND_ACCESS_TOKEN') }),
  z.object({ type: z.literal('markdown') }),
]);

// ---------------------------------------------------------------- team config

const weekday = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);

export const TeamConfigSchema = z
  .object({
    $schema: z.string().optional(),
    team: z.object({
      name: z.string().min(1),
      number: z.string().optional(),
      program: z.enum(['FTC', 'FRC', 'FLL', 'VEX', 'other']).default('FTC'),
      /** IANA time zone. Decides which "day" a practice session belongs to. */
      timezone: z.string().default('America/New_York'),
      /** The team's own colours, shown in the app beside its logo. The ShopTalk look stays otherwise. */
      colors: z.object({ primary: hexColor, accent: hexColor }).optional(),
    }),
    /**
     * The competition season everything is filed under, e.g. { "id": "2026-2027", "name": "BIOBUZZ" }.
     * Omit it and the season is worked out from the date (seasons start in September).
     */
    season: z
      .object({ id: z.string().regex(/^\d{4}-\d{4}$/, 'Use years like 2026-2027'), name: z.string().min(1) })
      .optional(),
    /** Name of a built-in preset (e.g. "party"), or a full process definition. */
    process: z.union([z.string(), ProcessSchema]),
    robots: z
      .array(
        z.object({
          id,
          name: z.string().min(1),
          color: hexColor,
          /** Old or other ids that still mean this robot, e.g. ["mentors"] after a rename: old QR labels and queued captures keep working. */
          aliases: z.array(z.string().regex(/^[a-z0-9][a-z0-9_-]*$/, 'Use lowercase words')).default([]),
          /**
           * A mentor bot: the code mirror of this team robot (its id). Mentors have no robot of their own; they code
           * ahead on a mirror the team can pull ideas from. Mentor bots are listed after the team's robots, smaller.
           */
          mirrors: id.optional(),
          /**
           * ShopTalk Quest: the folder this robot's branches live in, e.g. "bots/mentors/green". Its main branch is
           * <folder>/main, and quests go in <folder>/quest/..., <folder>/task/... and <folder>/self/....
           * Omit it to use quest.branchRoot.
           */
          branchRoot: branchFolder.optional(),
        }),
      )
      .min(1),
    subsystems: z
      .array(
        z.object({
          id,
          name: z.string().min(1),
          /** Limit to some robots; omit for all robots. */
          robots: z.array(id).optional(),
          /** Other words for it in commit scopes, e.g. ["auto", "paths"] for autonomous: R(auto): ... */
          aliases: z.array(z.string().regex(/^[a-z0-9][a-z0-9_-]*$/, 'Use lowercase words')).default([]),
        }),
      )
      .default([]),
    /**
     * FLL Challenge: the season's robot-game missions, e.g. { "id": "m03", "code": "M03", "name": "...", "points": 30 }.
     * A note can name the missions it is about. A mentor types them from the Robot Game Rulebook each season.
     */
    missions: z
      .array(z.object({ id, code: z.string().min(1).max(8), name: z.string().min(1).max(60), points: z.number().int().min(0).max(500).nullable().default(null) }))
      .max(30)
      .default([]),
    timers: z
      .object({
        /** Buzz phones every N minutes during practice ("Snapshot time!"). null = off. */
        checkpointMinutes: z.number().int().min(10).max(180).nullable().default(45),
        practiceSchedule: z.array(z.object({ day: weekday, start: hhmm, end: hhmm })).default([]),
      })
      .default({ checkpointMinutes: 45, practiceSchedule: [] }),
    capture: z
      .object({
        maxVoiceSeconds: z.number().int().min(15).max(300).default(90),
        maxPhotos: z.number().int().min(0).max(10).default(4),
        /** Short videos per capture (recorded in the app or picked from the phone's library). */
        maxVideos: z.number().int().min(0).max(4).default(2),
        maxVideoSeconds: z.number().int().min(5).max(120).default(30),
      })
      .default({ maxVoiceSeconds: 90, maxPhotos: 4, maxVideos: 2, maxVideoSeconds: 30 }),
    privacy: z
      .object({
        /** Must be true before any student audio or text goes to a cloud AI plug-in. */
        cloudAiAllowed: z.boolean().default(false),
        /** Hours to keep uploaded audio after transcription (0 = delete right away). */
        audioRetentionHours: z.number().int().min(0).max(720).default(0),
        photoRetentionDays: z.number().int().min(1).max(365).default(30),
      })
      .default({ cloudAiAllowed: false, audioRetentionHours: 0, photoRetentionDays: 30 }),
    /**
     * Game Watch: the page where the game's publisher lists the manual, its sections and team updates, each
     * with a version. Checked hourly; a new or changed item shows a banner in the app and goes to any
     * Discord or Slack delivery. FTC: https://ftc-resources.firstinspires.org/ftc/game
     */
    gameWatch: z.object({ url: z.string().url() }).optional(),
    /** ShopTalk Quest: coding challenges (docs/quest.md). */
    quest: z
      .object({
        /** Where a robot's branches live, with {robot} for the robot's id. A robot's own branchRoot wins. */
        branchRoot: branchFolder.refine((s) => s.includes('{robot}'), 'Include {robot}, e.g. "bots/{robot}"').default('bots/{robot}'),
        /** Your own names for the quest roles, e.g. { "media": "Storyteller" }. Omit a role to keep its name. */
        roleLabels: z.object({ coder: z.string().min(1), tester: z.string().min(1), reviewer: z.string().min(1), media: z.string().min(1) }).partial().default({}),
      })
      .default({ branchRoot: 'bots/{robot}', roleLabels: {} }),
    digest: z
      .object({
        /** Local time (team timezone) the nightly session digest is built. */
        time: hhmm.default('21:00'),
      })
      .default({ time: '21:00' }),
    plugins: z.object({
      auth: z.array(AuthPluginSchema).min(1),
      transcriber: TranscriberPluginSchema.default({ type: 'browser-whisper', model: 'whisper-base.en' }),
      /** Used when the on-device transcriber is unavailable (old phone) and cloud AI is allowed. */
      transcriberFallback: TranscriberPluginSchema.optional(),
      summarizer: SummarizerPluginSchema.default({ type: 'none' }),
      sources: z.array(SourcePluginSchema).default([]),
      deliveries: z.array(DeliveryPluginSchema).default([{ type: 'markdown' }]),
    }),
  })
  .superRefine((c, ctx) => {
    const robotIds = c.robots.map((r) => r.id);
    const dupRobot = robotIds.find((r, i) => robotIds.indexOf(r) !== i);
    if (dupRobot) ctx.addIssue({ code: 'custom', path: ['robots'], message: `Robot id "${dupRobot}" is used twice` });

    c.robots.forEach((r, i) => {
      if (!r.mirrors) return;
      const team = c.robots.find((t) => t.id === r.mirrors);
      if (!team) ctx.addIssue({ code: 'custom', path: ['robots', i, 'mirrors'], message: `Unknown robot "${r.mirrors}" (robots: ${robotIds.join(', ')})` });
      else if (team.mirrors) ctx.addIssue({ code: 'custom', path: ['robots', i, 'mirrors'], message: `"${r.mirrors}" is a mentor bot itself: mirror a team robot` });
    });
    if (c.robots.every((r) => r.mirrors)) ctx.addIssue({ code: 'custom', path: ['robots'], message: 'Add at least one team robot (without "mirrors")' });

    const subIds = c.subsystems.map((s) => s.id);
    const dupSub = subIds.find((s, i) => subIds.indexOf(s) !== i);
    if (dupSub) ctx.addIssue({ code: 'custom', path: ['subsystems'], message: `Subsystem id "${dupSub}" is used twice` });

    c.subsystems.forEach((s, i) =>
      s.robots?.forEach((r) => {
        if (!robotIds.includes(r)) {
          ctx.addIssue({ code: 'custom', path: ['subsystems', i, 'robots'], message: `Unknown robot "${r}" (robots: ${robotIds.join(', ')})` });
        }
      }),
    );

    const cloud = [c.plugins.transcriber, c.plugins.transcriberFallback, c.plugins.summarizer].filter(
      (p) => p && p.type !== 'browser-whisper' && p.type !== 'none',
    );
    if (cloud.length && !c.privacy.cloudAiAllowed) {
      ctx.addIssue({
        code: 'custom',
        path: ['privacy', 'cloudAiAllowed'],
        message: `Cloud AI plug-ins (${cloud.map((p) => p!.type).join(', ')}) are configured but privacy.cloudAiAllowed is false. Get your team's approval, then set it to true.`,
      });
    }
  });

export type Process = z.infer<typeof ProcessSchema>;
export type Step = z.infer<typeof StepSchema>;
export type TeamConfig = z.infer<typeof TeamConfigSchema>;
/** A team config whose `process` has been resolved from a preset name to a full definition. */
export type ResolvedConfig = Omit<TeamConfig, 'process'> & { process: Process };
