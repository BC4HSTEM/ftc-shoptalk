/**
 * FLL Challenge judging (docs/fll.md): PARTY notes filed under the rubric rows judges score.
 *
 * The rubrics score two judged areas, the Innovation Project and Robot Design, with the same five rows each:
 * Identify, Design, Create, Iterate and Communicate (levels 1–4). Core Values are watched across the whole session.
 * Each PARTY step's notes show one or two rows. A note's notebook (robot) says which area it is evidence for.
 */
import type { ResolvedConfig } from './config/schema';
import type { NotebookCapture } from './notebook';

export const RUBRIC_AREAS = ['innovation-project', 'robot-design', 'core-values'] as const;
export type RubricArea = (typeof RUBRIC_AREAS)[number];
export const AREA_NAMES: Record<RubricArea, string> = {
  'innovation-project': 'Innovation Project',
  'robot-design': 'Robot Design',
  'core-values': 'Core Values',
};

export const RUBRIC_ROWS = ['identify', 'design', 'create', 'iterate', 'communicate'] as const;
export type RubricRow = (typeof RUBRIC_ROWS)[number];
export const ROW_NAMES: Record<RubricRow, string> = {
  identify: 'Identify',
  design: 'Design',
  create: 'Create',
  iterate: 'Iterate',
  communicate: 'Communicate',
};

/** What judges look for in each row, in short, per area (from the BIOGLOW rubrics). */
export const ROW_ASKS: Record<'innovation-project' | 'robot-design', Record<RubricRow, string>> = {
  'innovation-project': {
    identify: 'A clear problem, researched from several sources',
    design: 'A project plan, with every team member involved',
    create: 'An original or improved idea, with a model or drawing',
    iterate: 'Sharing the solution, collecting feedback, improving it',
    communicate: 'A clear presentation of the solution and its impact',
  },
  'robot-design': {
    identify: 'A mission strategy, using building and coding resources',
    design: 'Every member contributing ideas, building and coding',
    create: 'Original or improved attachments and code, explained',
    iterate: 'Repeated testing of robot and code, with fixes',
    communicate: 'Explaining what they learned, celebrating progress',
  },
};

/** The rubric rows a PARTY step's notes are evidence for. */
export const STEP_ROWS: Record<string, RubricRow[]> = {
  pinpoint: ['identify'],
  analyze: ['design'],
  'rapid-prototype': ['create'],
  test: ['iterate'],
  'ask-why': ['iterate', 'communicate'],
};

/** Which judged area a notebook (robot) is for: by its id or name, else Robot Design. */
export function areaFor(robot: { id: string; name?: string } | undefined): RubricArea {
  const words = `${robot?.id ?? ''} ${robot?.name ?? ''}`.toLowerCase();
  if (/innovation|project|research/.test(words)) return 'innovation-project';
  if (/core|values|teamwork/.test(words)) return 'core-values';
  return 'robot-design';
}

export interface JudgingItem {
  text: string;
  by: string;
  date: string;
  step: string;
  notebook: string;
  topic: string | null;
  missions: string[];
  /** False for an AI draft nobody has checked yet. */
  checked: boolean;
}
export interface JudgingArea {
  area: RubricArea;
  name: string;
  /** Rows for the two judged areas; Core Values notes are one list (row null). */
  rows: { row: RubricRow | null; name: string; asks: string | null; items: JudgingItem[] }[];
}

/**
 * A season's notes grouped for the judging session: area → rubric row → the students' words. A sorted (PARTY) note
 * gives one piece per step; an unsorted note counts under the step it was saved with.
 */
export function judgingSummary(captures: NotebookCapture[], config: ResolvedConfig): JudgingArea[] {
  const steps = config.process.steps;
  const missionName = (id: string) => {
    const m = (config.missions ?? []).find((x) => x.id === id);
    return m ? `${m.code} ${m.name}` : id;
  };
  const buckets = new Map<string, JudgingItem[]>();
  const put = (area: RubricArea, row: RubricRow | null, item: JudgingItem) => {
    const k = `${area}|${row ?? ''}`;
    buckets.set(k, [...(buckets.get(k) ?? []), item]);
  };
  for (const c of [...captures].sort((a, b) => a.at.localeCompare(b.at))) {
    const robot = config.robots.find((r) => r.id === c.robotId);
    const area = areaFor(robot);
    const base = {
      by: c.author,
      date: c.at.slice(0, 10),
      notebook: robot?.name ?? c.robotId,
      topic: config.subsystems.find((s) => s.id === c.subsystemId)?.name ?? null,
      missions: (c.missions ?? []).map(missionName),
    };
    const pieces: { stepId: string; text: string; checked: boolean }[] = c.party
      ? steps.filter((s) => c.party!.steps[s.id]?.trim()).map((s) => ({ stepId: s.id, text: c.party!.steps[s.id].trim(), checked: Boolean(c.party!.checkedBy) }))
      : (c.note ?? c.transcript)?.trim()
        ? [{ stepId: c.stepId, text: (c.note ?? c.transcript)!.trim(), checked: true }]
        : [];
    for (const p of pieces) {
      const step = steps.find((s) => s.id === p.stepId);
      const item = { ...base, text: p.text, step: step ? `${step.letter}: ${step.name}` : p.stepId, checked: p.checked };
      if (area === 'core-values') put(area, null, item);
      else for (const row of STEP_ROWS[p.stepId] ?? ['communicate']) put(area, row, item);
    }
  }
  return RUBRIC_AREAS.map((area) => ({
    area,
    name: AREA_NAMES[area],
    rows:
      area === 'core-values'
        ? [{ row: null, name: 'Core Values moments', asks: 'Teamwork, discovery, inclusion, innovation, impact and fun', items: buckets.get(`${area}|`) ?? [] }]
        : RUBRIC_ROWS.map((row) => ({ row, name: ROW_NAMES[row], asks: ROW_ASKS[area][row], items: buckets.get(`${area}|${row}`) ?? [] })),
  }));
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** The judging summary as a printable page (save as PDF), one section per judged area. */
export function judgingHtml(areas: JudgingArea[], season: { id: string; name: string }, config: ResolvedConfig): string {
  const team = esc(config.team.name);
  const item = (i: JudgingItem) =>
    `<li><p>${esc(i.text)}</p><p class="meta">${esc(i.by)} · ${esc(i.date)} · ${esc(i.notebook)}${i.topic ? ` › ${esc(i.topic)}` : ''} · ${esc(i.step)}${
      i.missions.length ? ` · ${esc(i.missions.join(', '))}` : ''
    }${i.checked ? '' : ' · <b>AI draft, not checked yet</b>'}</p></li>`;
  const section = (a: JudgingArea) => `<section class="area">
  <h2>${esc(a.name)}</h2>
  ${a.rows
    .map(
      (r) => `<div class="row"><h3>${esc(r.name)}${r.asks ? ` <span>${esc(r.asks)}</span>` : ''}</h3>${
        r.items.length ? `<ul>${r.items.map(item).join('')}</ul>` : '<p class="none">No notes yet for this row.</p>'
      }</div>`,
    )
    .join('\n')}
</section>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${team} · judging summary · ${esc(season.name)}</title>
<style>
  body { font: 11pt/1.4 system-ui, sans-serif; color: #222; margin: 24px; }
  h1 { font-size: 18pt; margin: 0 0 4px; } .sub { color: #666; margin: 0 0 16px; }
  .area { break-before: page; } .area:first-of-type { break-before: auto; }
  h2 { font-size: 15pt; border-bottom: 2px solid #4DB583; padding-bottom: 4px; }
  h3 { font-size: 12pt; margin: 14px 0 6px; } h3 span { font-weight: 400; color: #666; font-size: 10pt; }
  ul { margin: 0; padding-left: 18px; } li { margin: 0 0 8px; break-inside: avoid; } li p { margin: 0; }
  .meta { color: #666; font-size: 9pt; } .none { color: #999; font-style: italic; }
  @media print { body { margin: 0; } }
</style></head><body>
<h1>${team}: judging summary</h1>
<p class="sub">${esc(season.name)} · our notes filed under the rubric rows, in our own words. The official rubric and the Challenge Updates decide.</p>
${areas.map(section).join('\n')}
</body></html>`;
}

/** Columns of the judging Canva file: one row per judged area and rubric row (docs/fll.md). */
export const JUDGING_CANVA_COLUMNS = ['area', 'row', 'row_ref', 'asks', 'evidence', 'count', 'team_members', 'notebooks', 'missions', 'dates'] as const;

/**
 * The judging summary as a Canva Bulk Create file: one page per rubric row (and one for Core Values moments).
 * Give it only reviewed notes (canva.ts reviewedEntries); unchecked AI drafts are left out here too.
 */
export function judgingCanvaCsv(areas: JudgingArea[], cell: (v: string | number) => string, bullets: (items: string[]) => string): string {
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  const rows = areas.flatMap((a) =>
    a.rows.map((r) => {
      const items = r.items.filter((i) => i.checked);
      const dates = uniq(items.map((i) => i.date)).sort();
      return [
        a.name, r.name, `${a.name} · ${r.name}`, r.asks ?? '',
        bullets(items.map((i) => `${i.text} (${i.by}, ${i.date})`)),
        items.length,
        uniq(items.map((i) => i.by)).join(', '),
        uniq(items.map((i) => i.notebook)).join(', '),
        uniq(items.flatMap((i) => i.missions)).join(', '),
        dates.length ? (dates.length === 1 ? dates[0] : `${dates[0]} to ${dates[dates.length - 1]}`) : '',
      ];
    }),
  );
  return [JUDGING_CANVA_COLUMNS.join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n') + '\r\n';
}
