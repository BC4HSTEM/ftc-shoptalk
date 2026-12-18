/**
 * Canva exports of the documentation notebook, for mentors. Two files, both built from reviewed entries only:
 *
 * - a Bulk Create CSV: one row per notebook page (practice day → robot → mechanism, plus the field build), with
 *   short text cells a Canva text box can hold. Connect it to a "notebook page" design kept apart from the
 *   engineering portfolio, then copy finished pages into the portfolio by hand.
 * - an engineering notepad: one printable page per practice day, to save as PDF and import into Canva.
 *
 * Reviewed means: a note a mentor published (publishedAt), with only the PARTY entry a student checked (never an
 * unchecked AI draft); PARTY commits (they passed the commit check); and measurements (numbers, not words).
 * Photos a mentor approved, of published notes, come as their public links (the ones the team website uses).
 * Never videos, no audio, and authors are roster names, which are first names.
 * Pure: it takes the entries `loadNotebook` reads, so it can be tested with fixtures.
 */
import type { ResolvedConfig } from './config/schema';
import { describeMeasurement } from './measurements';
import { buildNotebook, type NotebookDay, type NotebookEntry } from './notebook';

/** Longest text in one CSV cell; longer text is cut at a word and ends with "…". */
export const CANVA_CELL_LIMIT = 600;
/** Longest one-line cell (summaries). */
export const CANVA_LINE_LIMIT = 220;
/** Photo columns in the CSV (photo_1 …); Canva Bulk Create fills one image frame per column. */
export const CANVA_PHOTO_COLUMNS = 4;

/** Only what a mentor or a check has reviewed. */
export function reviewedEntries(entries: NotebookEntry[]): NotebookEntry[] {
  return entries.flatMap((e): NotebookEntry[] => {
    if (e.kind !== 'capture') return [e];
    if (!e.publishedAt) return [];
    const party = e.party?.checkedBy ? e.party : null;
    return [{ ...e, party, hasAudio: false }];
  });
}

/** Cuts text at a word so it fits in `limit` characters, ending with "…". */
export function clip(text: string, limit: number): string {
  const s = text.replace(/\s+/g, ' ').trim();
  if (s.length <= limit) return s;
  const cut = s.slice(0, limit - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > limit * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.—-]+$/, '')}…`;
}

export interface CanvaPage {
  page: number;
  date: string;
  dateLong: string;
  sessionSummary: string;
  bot: string;
  mechanism: string;
  /** Letters of the steps on this page, in process order: "P · R · T". */
  partySteps: string;
  /** The step with the most entries on this page. */
  partyStep: string;
  partyStepName: string;
  summary: string;
  /** Text per step id. */
  steps: Record<string, string[]>;
  dev: string[];
  build: string[];
  measurements: string[];
  next: string[];
  rootCause: string[];
  people: string[];
  photos: number;
  /** Links to the page's approved photos (published notes only), oldest first. Never videos. */
  photoUrls: string[];
  pageRef: string;
}

const longDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The words of one entry for a page, without the author. */
function words(e: NotebookEntry): string {
  if (e.kind === 'commit') return e.summary;
  if (e.kind === 'measurement') return `${e.element ? `${e.element}: ` : ''}${e.what} = ${describeMeasurement(e)}`;
  return e.note ?? e.transcript ?? (e.photoCount ? plural(e.photoCount, 'photo') : '');
}

/** One page per day → robot → mechanism, then one per day for the field build. Oldest day first. */
export function canvaPages(entries: NotebookEntry[], config: ResolvedConfig): CanvaPage[] {
  const days = buildNotebook(reviewedEntries(entries), config).sort((a, b) => a.date.localeCompare(b.date));
  const pages: CanvaPage[] = [];
  const stepIds = config.process.steps.map((s) => s.id);

  const page = (d: NotebookDay, bot: string, mechanism: string, list: NotebookEntry[], isDev: (e: NotebookEntry) => boolean): CanvaPage => {
    const steps: Record<string, string[]> = Object.fromEntries(stepIds.map((id) => [id, []]));
    const p: CanvaPage = {
      page: pages.length + 1, date: d.date, dateLong: longDate(d.date), sessionSummary: d.overview, bot, mechanism,
      partySteps: '', partyStep: '', partyStepName: '', summary: '', steps,
      dev: [], build: [], measurements: [], next: [], rootCause: [], people: [], photos: 0, photoUrls: [],
      pageRef: `${d.date} · ${bot} · ${mechanism}`,
    };
    const count: Record<string, number> = {};
    const bump = (id: string | null) => { if (id && id in steps) count[id] = (count[id] ?? 0) + 1; };
    for (const e of list) {
      if (!p.people.includes(e.author)) p.people.push(e.author);
      if (e.kind === 'measurement') {
        p.measurements.push(words(e));
        bump(e.stepId);
        if (e.stepId && e.stepId in steps) steps[e.stepId].push(words(e));
        continue;
      }
      const text = words(e);
      if (e.kind === 'capture') {
        p.photos += e.photoCount;
        p.photoUrls.push(...(e.photoUrls ?? []));
      }
      if (e.kind === 'capture' && e.party) {
        for (const id of stepIds) {
          const t = e.party.steps[id];
          if (t) { steps[id].push(t); bump(id); }
        }
      } else if (text) {
        if (e.stepId in steps) steps[e.stepId].push(text);
        bump(e.stepId);
      }
      if (text) (isDev(e) ? p.dev : p.build).push(`${text} (${e.author})`);
      if (e.kind === 'commit') {
        if (e.sections.next) p.next.push(e.sections.next);
        if (e.sections.rootCause) p.rootCause.push(e.sections.rootCause);
      }
    }
    const used = config.process.steps.filter((s) => count[s.id]);
    p.partySteps = used.map((s) => s.letter).join(' · ');
    const main = [...used].sort((a, b) => count[b.id] - count[a.id])[0];
    p.partyStep = main?.letter ?? '';
    p.partyStepName = main?.name ?? '';
    const n = (k: NotebookEntry['kind']) => list.filter((e) => e.kind === k).length;
    const what = [n('capture') && plural(n('capture'), 'note'), n('commit') && plural(n('commit'), 'commit'), n('measurement') && plural(n('measurement'), 'measurement')].filter(Boolean);
    p.summary = `${what.join(', ')} by ${p.people.join(', ')}${used.length ? `. Steps: ${used.map((s) => s.name).join(', ')}` : ''}.`;
    return p;
  };

  for (const d of days) {
    for (const r of d.robots)
      for (const m of r.mechanisms) {
        const dev = new Set(m.dev);
        pages.push(page(d, r.name, m.name, [...m.dev, ...m.build].sort((a, b) => a.at.localeCompare(b.at)), (e) => dev.has(e)));
      }
    for (const f of d.field) pages.push(page(d, 'Field build', f.element, f.measurements, () => false));
  }
  return pages;
}

/** The CSV columns, in order. Canva shows these names when connecting data to a design. */
export function canvaColumns(config: ResolvedConfig): string[] {
  return [
    'page', 'date', 'date_long', 'session_summary', 'bot', 'mechanism', 'party_steps', 'party_step', 'party_step_name', 'summary',
    ...config.process.steps.map((s) => `${s.letter.toLowerCase()}_notes`),
    'dev_notes', 'build_notes', 'measurements', 'next_steps', 'root_cause', 'team_members', 'photos',
    ...Array.from({ length: CANVA_PHOTO_COLUMNS }, (_, i) => `photo_${i + 1}`), 'page_ref',
  ];
}

/**
 * One CSV cell. Quotes per RFC 4180. A cell that a spreadsheet could run as a formula (= + @, or a minus sign
 * followed by a formula) gets a leading ', but plain text like "-5 is too slow" is left alone so it reads well
 * on a Canva page.
 */
export function canvaCell(v: string | number): string {
  let s = String(v);
  if (typeof v === 'string' && (/^[=+@\t\r]/.test(s) || /^-[^ ]*[=(]/.test(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One bullet per line ("• text"), cut so the whole cell fits in CANVA_CELL_LIMIT. */
export function bulletCell(items: string[], limit = CANVA_CELL_LIMIT): string {
  let out = '';
  for (const t of items) {
    const sep = out ? '\n' : '';
    const bullet = `• ${t.replace(/\s+/g, ' ').trim()}`;
    if (out.length + sep.length + bullet.length <= limit) { out += sep + bullet; continue; }
    const room = limit - out.length - sep.length;
    if (room > 40) out += sep + clip(bullet, room);
    else out = `${out.slice(0, limit - 1)}…`;
    break;
  }
  return out;
}

/** "3 photos", plus which ones are not in the photo columns, or not approved or uploaded. */
function photoNote(p: CanvaPage): string {
  if (!p.photos) return '';
  const extra = p.photoUrls.length - CANVA_PHOTO_COLUMNS;
  const missing = p.photos - p.photoUrls.length;
  return [
    plural(p.photos, 'photo'),
    extra > 0 && `${extra} more in ShopTalk`,
    missing > 0 && `${missing} not approved or not uploaded`,
  ].filter(Boolean).join(', ');
}

/** The Bulk Create CSV: UTF-8 with a byte-order mark (so Excel and Sheets read accents), CRLF line ends. */
export function canvaCsv(pages: CanvaPage[], config: ResolvedConfig): string {
  const head = canvaColumns(config);
  const rows = pages.map((p) => [
    p.page, p.date, p.dateLong, clip(p.sessionSummary, CANVA_LINE_LIMIT), p.bot, p.mechanism, p.partySteps, p.partyStep, p.partyStepName,
    clip(p.summary, CANVA_LINE_LIMIT),
    ...config.process.steps.map((s) => bulletCell(p.steps[s.id] ?? [])),
    bulletCell(p.dev), bulletCell(p.build), bulletCell(p.measurements), bulletCell(p.next), bulletCell(p.rootCause),
    p.people.join(', '), photoNote(p),
    ...Array.from({ length: CANVA_PHOTO_COLUMNS }, (_, i) => p.photoUrls[i] ?? ''), p.pageRef,
  ]);
  return `﻿${[head.join(','), ...rows.map((r) => r.map(canvaCell).join(','))].join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------- the printable engineering notepad

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Tab colours for PARTY letters; other processes fall back to the orange. */
const TAB_COLORS: Record<string, string> = { P: '#FF8A3D', A: '#5AD872', R: '#FFD23F', T: '#4CC9F0', Y: '#F15BB5' };

/**
 * The notepad: a self-contained HTML page (no scripts), one sheet per practice day, sized for US Letter. Print it
 * to PDF and import the PDF into Canva, which turns each sheet into an editable page.
 */
export function notepadHtml(pages: CanvaPage[], season: { id: string; name: string }, config: ResolvedConfig): string {
  const team = esc(config.team.name);
  const byDay = new Map<string, CanvaPage[]>();
  for (const p of pages) byDay.set(p.date, [...(byDay.get(p.date) ?? []), p]);
  const steps = config.process.steps;

  const list = (items: string[]) => (items.length ? `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="none">—</p>');
  const sheet = ([date, ps]: [string, CanvaPage[]]) => {
    const on = new Set(ps.flatMap((p) => steps.filter((s) => (p.steps[s.id] ?? []).length).map((s) => s.id)));
    const tabs = steps
      .map((s) => `<div class="tab${on.has(s.id) ? ' on' : ''}" style="--c:${TAB_COLORS[s.letter] ?? '#FF8A3D'}" title="${esc(s.name)}">${esc(s.letter)}</div>`)
      .join('');
    const blocks = ps
      .map((p) => {
        const stepRows = steps
          .filter((s) => (p.steps[s.id] ?? []).length)
          .map((s) => `<div class="step"><span class="chip" style="--c:${TAB_COLORS[s.letter] ?? '#FF8A3D'}">${esc(s.letter)}</span><div><b>${esc(s.name)}</b>${list(p.steps[s.id])}</div></div>`)
          .join('');
        return `<section class="block">
  <h3>${esc(p.bot)} <span>· ${esc(p.mechanism)}</span></h3>
  <p class="meta">${esc(p.summary)}${p.photos > p.photoUrls.length ? ` ${esc(plural(p.photos - p.photoUrls.length, 'photo'))} not approved or not uploaded.` : ''}</p>
  ${stepRows ? `<div class="steps">${stepRows}</div>` : ''}
  <div class="cols"><div><h4>Dev (code)</h4>${list(p.dev)}</div><div><h4>Build</h4>${list(p.build)}</div></div>
  ${p.measurements.length ? `<h4>Measurements</h4>${list(p.measurements)}` : ''}
  ${p.rootCause.length ? `<h4>Root cause</h4>${list(p.rootCause)}` : ''}
  ${p.next.length ? `<h4>Next</h4>${list(p.next)}` : ''}
  ${p.photoUrls.length ? `<div class="photos">${p.photoUrls.map((u, i) => `<img src="${esc(u)}" alt="${esc(`${p.bot} ${p.mechanism}, photo ${i + 1}`)}" loading="eager">`).join('')}</div>` : ''}
</section>`;
      })
      .join('\n');
    return `<article class="sheet">
<div class="tabs">${tabs}</div>
<header><p class="kicker">${team} · Engineering notepad · ${esc(season.name !== season.id ? `${season.id} ${season.name}` : season.id)}</p>
<h2>${esc(longDate(date))}</h2>
<p class="overview">${esc(ps[0]?.sessionSummary ?? '')}</p></header>
${blocks}
<footer>${esc(date)} · pages ${ps[0].page}–${ps[ps.length - 1].page} of the Canva export</footer>
</article>`;
  };

  const body = byDay.size
    ? [...byDay.entries()].map(sheet).join('\n')
    : '<article class="sheet"><header><h2>Nothing reviewed yet</h2><p class="overview">Publish notes from the notebook first: only reviewed entries are exported.</p></header></article>';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${team} · Engineering notepad ${esc(season.id)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@600;800&family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>
@page { size: letter; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; background: #d9d3c4; font: 11pt/1.4 Inter, Arial, sans-serif; color: #373435; }
.hint { max-width: 8.5in; margin: 16px auto; font-size: 10pt; }
.sheet { position: relative; width: 8.5in; min-height: 11in; margin: 16px auto; padding: 0.6in 0.95in 0.7in 0.6in;
  background-color: #FBF6EC; box-shadow: 0 2px 10px rgba(0,0,0,.15); break-after: page;
  background-image: linear-gradient(rgba(55,52,53,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(55,52,53,.07) 1px, transparent 1px);
  background-size: 0.25in 0.25in; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.tabs { position: absolute; top: 0.9in; right: 0; display: flex; flex-direction: column; gap: 6px; }
.tab { width: 0.42in; height: 0.62in; border-radius: 8px 0 0 8px; background: #e8e1d2; color: #9a938a;
  font: 800 16pt 'Bricolage Grotesque', Arial, sans-serif; display: flex; align-items: center; justify-content: center; }
.tab.on { background: var(--c); color: #373435; }
.kicker { margin: 0; font-size: 8.5pt; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: #C2501C; }
h2 { margin: 4px 0 6px; font: 800 24pt/1.1 'Bricolage Grotesque', Arial, sans-serif; }
.overview { margin: 0 0 14px; color: #4A4542; }
.block { break-inside: avoid; background: rgba(255,255,255,.72); border: 1px solid #e3dccb; border-radius: 10px; padding: 10px 14px; margin: 0 0 12px; }
h3 { margin: 0; font: 800 14pt 'Bricolage Grotesque', Arial, sans-serif; }
h3 span { font-weight: 600; color: #C2501C; }
h4 { margin: 8px 0 2px; font-size: 9pt; letter-spacing: .06em; text-transform: uppercase; color: #C2501C; }
.meta { margin: 2px 0 6px; font-size: 9.5pt; color: #4A4542; }
.steps { display: grid; gap: 6px; margin: 6px 0; }
.step { display: grid; grid-template-columns: 0.32in 1fr; gap: 8px; }
.chip { width: 0.3in; height: 0.3in; border-radius: 6px; background: var(--c); display: flex; align-items: center; justify-content: center;
  font: 800 11pt 'Bricolage Grotesque', Arial, sans-serif; }
.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
ul { margin: 2px 0; padding-left: 1.1em; }
li { margin: 1px 0; }
.none { margin: 2px 0; color: #9a938a; }
.photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 8px; }
.photos img { width: 100%; height: 1.7in; object-fit: cover; border-radius: 6px; border: 1px solid #e3dccb; break-inside: avoid; }
footer { position: absolute; bottom: 0.35in; left: 0.6in; font-size: 8pt; color: #9a938a; }
@media print { body { background: none; } .hint { display: none; } .sheet { margin: 0; box-shadow: none; } }
</style></head>
<body>
<p class="hint">Print this page and choose <b>Save as PDF</b> (Letter, no margins, background graphics on). In Canva, upload the PDF: each day becomes an editable page. Keep it in its own design, then copy pages into the portfolio.</p>
${body}
</body></html>
`;
}
