/**
 * Exports of the documentation notebook: Markdown (for the portfolio, Google Docs and Canva) and CSV (one row
 * per entry, for Google Sheets). Pure: they take the days `buildNotebook` makes, so every view groups alike.
 */
import type { ResolvedConfig } from './config/schema';
import { describeMeasurement, verdict } from './measurements';
import type { NotebookDay, NotebookEntry } from './notebook';

const SECTION_LABELS: Record<string, string> = { problem: 'Problem', did: 'Did', result: 'Result', next: 'Next', rootCause: 'Root cause' };

const stepName = (config: ResolvedConfig, stepId: string | null) => {
  const s = config.process.steps.find((p) => p.id === stepId);
  return s ? `${s.letter} ${s.name}` : '';
};

/** One line of text for an entry, the same words the app shows. */
export function entryText(e: NotebookEntry): string {
  if (e.kind === 'commit') return e.summary;
  if (e.kind === 'measurement') return `${e.element ? `${e.element}: ` : ''}${e.what} = ${describeMeasurement(e)}`;
  return [e.note, e.transcript].filter(Boolean).join(' — ') || (e.photoCount ? `${e.photoCount} photo(s)` : '(voice note)');
}

const time = (iso: string, tz: string) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/** Markdown: one heading per day, robot and mechanism, with Dev and Build lists. */
export function notebookMarkdown(days: NotebookDay[], season: { id: string; name: string }, config: ResolvedConfig): string {
  const tz = config.team.timezone;
  const out: string[] = [`# ${config.team.name} · Engineering notebook`, '', `Season ${season.id}${season.name !== season.id ? ` · ${season.name}` : ''}`, ''];
  const line = (e: NotebookEntry) => {
    const step = stepName(config, e.stepId);
    const head = `- **${time(e.at, tz)}** ${step ? `[${step}] ` : ''}${entryText(e)} — ${e.author}`;
    if (e.kind === 'commit') {
      const link = e.url ? ` ([${e.sha.slice(0, 7)}](${e.url}))` : '';
      const parts = Object.entries(e.sections)
        .filter(([k, v]) => v && k in SECTION_LABELS)
        .map(([k, v]) => `  - ${SECTION_LABELS[k]}: ${v}`);
      return [head + link, ...parts];
    }
    if (e.kind === 'measurement' && (e.method || e.note)) return [head, ...[e.method && `  - Method: ${e.method}`, e.note && `  - Note: ${e.note}`].filter(Boolean) as string[]];
    if (e.kind === 'capture' && e.party) {
      const parts = config.process.steps.filter((s) => e.party!.steps[s.id]).map((s) => `  - ${s.letter} · ${s.name}: ${e.party!.steps[s.id]}`);
      const check = e.party.flags.length ? [`  - Check these numbers: ${e.party.flags.join(', ')}`] : [];
      const label = e.party.checkedBy ? `  - *PARTY entry (checked by ${e.party.checkedBy})*` : '  - *PARTY draft (AI, check against the words above)*';
      return [head, label, ...parts, ...(e.party.checkedBy ? [] : check)];
    }
    return [head];
  };
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    const date = new Date(`${d.date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    out.push(`## ${date}`, '', `> ${d.overview}`, '');
    for (const r of d.robots) {
      out.push(`### ${r.name}`, '');
      for (const m of r.mechanisms) {
        out.push(`#### ${m.name}`, '');
        if (m.dev.length) out.push('**Dev**', '', ...m.dev.flatMap(line), '');
        if (m.build.length) out.push('**Build**', '', ...m.build.flatMap(line), '');
      }
    }
    if (d.field.length) {
      out.push('### Field build', '');
      for (const f of d.field) out.push(`#### ${f.element}`, '', ...f.measurements.flatMap(line), '');
    }
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

export const CSV_COLUMNS = [
  'date', 'time', 'robot', 'mechanism', 'side', 'kind', 'step', 'author', 'text',
  'value', 'unit', 'target', 'tolerance', 'result', 'problem', 'did', 'result_note', 'next', 'root_cause', 'link',
] as const;

/** RFC 4180 quoting; a leading = + - @ is prefixed with ' so a spreadsheet never runs it as a formula. */
export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV with one row per entry, oldest first, ready for Google Sheets. */
export function notebookCsv(days: NotebookDay[], config: ResolvedConfig): string {
  const tz = config.team.timezone;
  const rows: (string | number | null)[][] = [];
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    const add = (e: NotebookEntry, robot: string, mechanism: string, side: string) => {
      const m = e.kind === 'measurement' ? e : null;
      const c = e.kind === 'commit' ? e : null;
      rows.push([
        d.date, time(e.at, tz), robot, mechanism, side,
        e.kind === 'measurement' ? `${e.measureKind} measurement` : e.kind === 'commit' ? 'commit' : `${e.track} note`,
        stepName(config, e.stepId), e.author, entryText(e),
        m?.value ?? null, m?.unit ?? null, m?.target ?? null, m?.tolerance ?? null, m ? verdict(m.value, m.target, m.tolerance) : null,
        c?.sections.problem ?? null, c?.sections.did ?? null, c?.sections.result ?? null, c?.sections.next ?? null, c?.sections.rootCause ?? null,
        c?.url ?? null,
      ]);
    };
    for (const r of d.robots)
      for (const mech of r.mechanisms) {
        mech.dev.forEach((e) => add(e, r.name, mech.name, 'dev'));
        mech.build.forEach((e) => add(e, r.name, mech.name, 'build'));
      }
    for (const f of d.field) f.measurements.forEach((e) => add(e, 'Field build', f.element, 'field'));
  }
  return [CSV_COLUMNS.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n') + '\r\n';
}
