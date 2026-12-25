/**
 * "Plan with Garrett": suggested tasks for a quest, written so a mentor who has never coded can still guide students.
 * Pure helpers (prompt and parsing); src/worker/questplan.ts calls the model.
 *
 * Only the quest's own words, its task titles and the public repo's file names are sent: never names, notes or code.
 */
import { z } from 'zod';

export type PlanInput = {
  robotName: string;
  title: string;
  problem: string;
  plan: string | null;
  doneWhen: string;
  existingTasks: string[];
  /** Repo paths from the robot's main branch (Java and config), when GitHub answered. */
  files: string[];
};

const MAX_FILES_IN_PROMPT = 400;

/** Code files worth showing the model: the team's Java, skipping generated and vendor folders. */
export function codeFiles(paths: readonly string[]): string[] {
  return paths
    .filter((p) => /\.(java|kt)$/.test(p) && /(^|\/)TeamCode\//.test(p))
    .filter((p) => !/(^|\/)(build|third_party|lab)\//.test(p))
    .slice(0, MAX_FILES_IN_PROMPT);
}

export function planPrompt(i: PlanInput): { system: string; user: string } {
  const system = [
    'You are Garrett the Carrot, the guide for an FTC robotics team. Students are the heroes; you help them win.',
    'A mentor asks you to break a coding quest into tasks. The mentor may have NO coding experience, so write in plain words.',
    'Each task is something one student can do on their own branch in one or two practices.',
    'Most real tasks touch several files. List the files you think are involved, but they are only guesses for the student to confirm.',
    'Only name files from the list given; if none fit, give an empty list and say in the steps which kind of file to look for.',
    'For each task, say how a mentor who does not code can check it worked (something they can see the robot or simulator do),',
    'and give two or three questions the mentor can ask the student to help them think (never the answer).',
    'Do not write code. Use the PARTY steps: Pinpoint the Problem, Analyze & Brainstorm, Rapid Prototype & Build, Test & Measure, Ask why! Reflect & Iterate.',
    'Answer with JSON only, in this shape:',
    '{"tasks":[{"title":"short, under 80 characters","why":"one sentence","steps":["plain step"],"files":["path"],"check":"what the mentor watches for","ask":["question"]}],"mentorTips":"one or two sentences for the mentor"}',
    'Give 2 to 5 tasks, in the order they should be done. Do not repeat tasks the quest already has.',
  ].join('\n');
  const user = [
    `Robot: ${i.robotName}`,
    `Quest: ${i.title}`,
    `Problem: ${i.problem}`,
    i.plan ? `Ideas so far: ${i.plan}` : '',
    `Done when: ${i.doneWhen}`,
    i.existingTasks.length ? `Tasks it already has: ${i.existingTasks.join('; ')}` : 'It has no tasks yet.',
    i.files.length ? `Files in the robot code:\n${i.files.join('\n')}` : 'The file list is not available right now.',
  ]
    .filter(Boolean)
    .join('\n\n');
  return { system, user };
}

const line = (max: number) => z.string().trim().min(1).transform((s) => s.slice(0, max));
const SuggestionSchema = z.object({
  title: line(80),
  why: line(400).optional(),
  steps: z.array(line(300)).max(8).default([]),
  files: z.array(z.string().trim()).max(20).default([]),
  check: line(400).optional(),
  ask: z.array(line(300)).max(4).default([]),
});
const PlanSchema = z.object({ tasks: z.array(z.unknown()).max(8), mentorTips: line(600).optional() });

export type Suggestion = z.infer<typeof SuggestionSchema>;
export type Plan = { tasks: Suggestion[]; mentorTips?: string };

/** The model's answer as a plan, or null. Files not in the repo list are dropped, so a guess is never invented. */
export function parsePlan(answer: string, knownFiles: readonly string[]): Plan | null {
  const start = answer.indexOf('{');
  const end = answer.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(answer.slice(start, end + 1));
  } catch {
    return null;
  }
  const plan = PlanSchema.safeParse(raw);
  if (!plan.success) return null;
  const known = new Set(knownFiles);
  const tasks = plan.data.tasks
    .map((t) => SuggestionSchema.safeParse(t))
    .filter((r) => r.success)
    .map((r) => r.data)
    .map((t) => ({ ...t, files: known.size ? [...new Set(t.files.filter((f) => known.has(f)))] : [] }))
    .slice(0, 5);
  return tasks.length ? { tasks, mentorTips: plan.data.mentorTips } : null;
}

/** A suggestion as the details of a new task, so students see the why, the steps and how it will be checked. */
export function suggestionDetails(s: Suggestion): string {
  return [
    s.why,
    s.steps.length ? s.steps.map((x, n) => `${n + 1}. ${x}`).join('\n') : '',
    s.check ? `How we’ll check it: ${s.check}` : '',
    s.files.length ? 'Files are Garrett’s guesses: confirm them when you start.' : '',
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 4000);
}
