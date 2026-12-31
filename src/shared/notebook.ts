/**
 * The documentation notebook: entries grouped by practice day → robot → mechanism, each mechanism with a
 * dev side (code: commits and dev notes) and a build side (hardware notes and photos), plus an overview of
 * what the day accomplished. Pure, so the same grouping feeds the app, exports and the website.
 */
import type { ResolvedConfig } from './config/schema';

export interface NotebookCapture {
  kind: 'capture';
  id: string;
  robotId: string;
  subsystemId: string | null;
  stepId: string;
  author: string;
  at: string;
  track: 'build' | 'dev';
  note: string | null;
  transcript: string | null;
  hasAudio: boolean;
  photoCount: number;
  videoCount?: number;
  /** Stored photos and videos (n is their number on the capture), each with its mentor approval. */
  media?: { kind: 'photo' | 'video'; n: number; approvedAt: string | null }[];
  /**
   * Public links to the approved photos of a published note (photo storage on). Exports such as Canva use
   * these; videos are never exported.
   */
  photoUrls?: string[];
  /** When a mentor published it to the team website (null: not published). */
  publishedAt?: string | null;
  /** FLL Challenge: the missions this note is about (ids). */
  missions?: string[];
  /**
   * The design-process entry: an AI draft (summarizer plug-in) with numbers to check, until a student checks
   * it (checkedBy). A student can also write one by hand.
   */
  party?: { steps: Record<string, string>; flags: string[]; model: string; checkedBy?: string | null } | null;
}
export interface NotebookCommit {
  kind: 'commit';
  sha: string;
  robotId: string | null;
  subsystemId: string | null;
  area: string;
  stepId: string;
  summary: string;
  sections: Record<string, string>;
  author: string;
  at: string;
  url: string | null;
}
export interface NotebookMeasurement {
  kind: 'measurement';
  id: string;
  measureKind: 'mechanism' | 'field';
  robotId: string | null;
  subsystemId: string | null;
  element: string | null;
  what: string;
  value: number;
  unit: string;
  target: number | null;
  tolerance: number | null;
  method: string | null;
  source: string | null;
  stepId: string | null;
  note: string | null;
  author: string;
  at: string;
}
export type NotebookEntry = NotebookCapture | NotebookCommit | NotebookMeasurement;

export interface FieldElementDay {
  element: string;
  measurements: NotebookMeasurement[];
}

export interface MechanismDay {
  subsystemId: string | null;
  name: string;
  dev: NotebookEntry[];
  build: NotebookEntry[];
}
export interface RobotDay {
  robotId: string | null;
  name: string;
  mechanisms: MechanismDay[];
}
export interface NotebookDay {
  date: string;
  overview: string;
  counts: { notes: number; commits: number; photos: number; measurements: number; people: number };
  steps: { stepId: string; letter: string; count: number }[];
  robots: RobotDay[];
  /** The team's practice field build: measurements of game elements, grouped by element. */
  field: FieldElementDay[];
}

const SHARED = '(shared)';

/** Groups entries into notebook days, newest day first; entries inside a mechanism run oldest first. */
export function buildNotebook(entries: NotebookEntry[], config: ResolvedConfig): NotebookDay[] {
  const tz = config.team.timezone;
  const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  const robotOrder = (id: string | null) => (id === null ? 1e6 : config.robots.findIndex((r) => r.id === id));
  const subOrder = (id: string | null) => (id === null ? 1e6 : config.subsystems.findIndex((s) => s.id === id));
  const robotName = (id: string | null) => (id === null ? 'Shared (all robots)' : (config.robots.find((r) => r.id === id)?.name ?? id));
  const subName = (id: string | null) => (id === null ? 'General' : (config.subsystems.find((s) => s.id === id)?.name ?? id));

  const days = new Map<string, NotebookEntry[]>();
  for (const e of entries) {
    const d = dayOf(e.at);
    days.set(d, [...(days.get(d) ?? []), e]);
  }

  return [...days.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, list]) => {
      const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at));
      const robots = new Map<string, Map<string, MechanismDay>>();
      const field = new Map<string, NotebookMeasurement[]>();
      for (const e of sorted) {
        if (e.kind === 'measurement' && e.measureKind === 'field') {
          const key = e.element ?? 'field';
          field.set(key, [...(field.get(key) ?? []), e]);
          continue;
        }
        const rKey = e.robotId ?? SHARED;
        const mKey = e.subsystemId ?? SHARED;
        const mechs = robots.get(rKey) ?? new Map<string, MechanismDay>();
        robots.set(rKey, mechs);
        const mech = mechs.get(mKey) ?? { subsystemId: e.subsystemId, name: subName(e.subsystemId), dev: [], build: [] };
        mechs.set(mKey, mech);
        const isDev = e.kind === 'commit' || (e.kind === 'capture' && e.track === 'dev');
        (isDev ? mech.dev : mech.build).push(e);
      }
      const robotDays: RobotDay[] = [...robots.entries()]
        .map(([key, mechs]) => {
          const robotId = key === SHARED ? null : key;
          return {
            robotId,
            name: robotName(robotId),
            mechanisms: [...mechs.values()].sort((a, b) => subOrder(a.subsystemId) - subOrder(b.subsystemId)),
          };
        })
        .sort((a, b) => robotOrder(a.robotId) - robotOrder(b.robotId));

      const notes = sorted.filter((e) => e.kind === 'capture').length;
      const commits = sorted.filter((e) => e.kind === 'commit').length;
      const measurements = sorted.filter((e) => e.kind === 'measurement').length;
      const photos = sorted.reduce((n, e) => n + (e.kind === 'capture' ? e.photoCount : 0), 0);
      const people = new Set(sorted.map((e) => e.author)).size;
      const steps = config.process.steps
        .map((s) => ({ stepId: s.id, letter: s.letter, count: sorted.filter((e) => e.stepId === s.id).length }))
        .filter((s) => s.count > 0);

      const fieldDays = [...field.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([element, list]) => ({ element, measurements: list }));
      const counts = { notes, commits, photos, measurements, people };
      return { date, overview: overviewText(robotDays, fieldDays, counts, steps, config), counts, steps, robots: robotDays, field: fieldDays };
    });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** A plain-language summary of the day, without any AI: who did how much, on which robots and mechanisms. */
function overviewText(
  robots: RobotDay[],
  field: FieldElementDay[],
  c: { notes: number; commits: number; photos: number; measurements: number; people: number },
  steps: { letter: string; count: number }[],
  config: ResolvedConfig,
): string {
  const what = [
    c.notes && plural(c.notes, 'build note'),
    c.commits && plural(c.commits, 'code commit'),
    c.photos && plural(c.photos, 'photo'),
    c.measurements && plural(c.measurements, 'measurement'),
  ].filter(Boolean) as string[];
  const fieldWhere = field.length ? [`the field build (${field.map((f) => f.element).join(', ')})`] : [];
  const where = robots.map((r) => `${r.robotId === null ? 'shared work' : r.name} (${r.mechanisms.map((m) => m.name.toLowerCase()).join(', ')})`);
  const stepNames = steps
    .sort((a, b) => b.count - a.count)
    .map((s) => `${config.process.steps.find((p) => p.letter === s.letter)?.name ?? s.letter} ×${s.count}`);
  const who = c.people === 1 ? '1 person' : `${c.people} people`;
  const stepsText = stepNames.length ? ` Steps: ${stepNames.join(', ')}.` : '';
  return `${who} logged ${list(what)} on ${list([...where, ...fieldWhere])}.${stepsText}`;
}
