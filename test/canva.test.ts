import { describe, expect, it } from 'vitest';
import teamConfig from '../shoptalk.config.json';
import { bulletCell, canvaCell, canvaColumns, canvaCsv, canvaPages, CANVA_CELL_LIMIT, clip, notepadHtml, reviewedEntries } from '../src/shared/canva';
import { loadConfig } from '../src/shared/config/load';
import type { NotebookEntry } from '../src/shared/notebook';

const config = loadConfig(teamConfig);
const season = { id: '2026-2027', name: 'BIOBUZZ' };

const entries: NotebookEntry[] = [
  {
    kind: 'commit', sha: 'abc1234def', robotId: 'green', subsystemId: 'intake', area: 'intake', stepId: 'ask-why',
    summary: 'auto intake jammed on nectar', sections: { problem: 'jams', rootCause: 'gap too narrow for nectar', did: 'widened', next: 'T on the field Thursday' },
    author: 'Sam', at: '2026-12-13T22:00:00Z', url: 'https://github.com/x/y/commit/abc1234def',
  },
  {
    kind: 'capture', id: 'c1', robotId: 'green', subsystemId: 'intake', stepId: 'rapid-prototype', author: 'Maya',
    at: '2026-12-13T21:00:00Z', track: 'build', note: 'Widened the gap, "a lot"', transcript: null, hasAudio: true, photoCount: 2,
    photoUrls: ['https://shoptalk.test/api/public/photos/c1/0', 'https://shoptalk.test/api/public/photos/c1/1'],
    publishedAt: '2026-12-14T01:00:00Z',
    party: { steps: { 'rapid-prototype': 'Widened the roller gap to 4 cm.', test: '9 of 10 pickups passed.' }, flags: [], model: 'm', checkedBy: 'Maya' },
  },
  {
    kind: 'capture', id: 'draft', robotId: 'green', subsystemId: 'intake', stepId: 'test', author: 'Kim',
    at: '2026-12-13T21:30:00Z', track: 'build', note: 'Not reviewed yet', transcript: null, hasAudio: false, photoCount: 0, publishedAt: null,
  },
  {
    kind: 'capture', id: 'c3', robotId: 'orange', subsystemId: 'drivetrain', stepId: 'pinpoint', author: 'Ana',
    at: '2026-12-13T20:00:00Z', track: 'dev', note: 'secret AI words', transcript: null, hasAudio: false, photoCount: 0,
    publishedAt: '2026-12-14T01:00:00Z',
    party: { steps: { pinpoint: 'UNCHECKED AI DRAFT' }, flags: ['3'], model: 'm', checkedBy: null },
  },
  {
    kind: 'measurement', id: 'm1', measureKind: 'field', robotId: null, subsystemId: null, element: 'hive', what: 'height',
    value: 30, unit: 'in', target: 30, tolerance: 0.25, method: 'tape measure', source: null, stepId: 'test', note: null,
    author: 'Kim', at: '2026-12-10T20:00:00Z',
  },
];

describe('reviewedEntries', () => {
  it('keeps published notes, commits and measurements, and drops unchecked AI drafts and audio', () => {
    const r = reviewedEntries(entries);
    expect(r.map((e) => (e.kind === 'commit' ? e.sha : e.id))).toEqual(['abc1234def', 'c1', 'c3', 'm1']);
    const c3 = r.find((e) => e.kind === 'capture' && e.id === 'c3');
    expect(c3 && c3.kind === 'capture' && c3.party).toBeNull();
    expect(r.every((e) => e.kind !== 'capture' || !e.hasAudio)).toBe(true);
  });
});

describe('canvaPages', () => {
  const pages = canvaPages(entries, config);
  it('makes one page per day, robot and mechanism, oldest day first, robots in config order', () => {
    expect(pages.map((p) => p.pageRef)).toEqual([
      '2026-12-10 · Field build · hive',
      '2026-12-13 · Orange Bot · Drivetrain',
      '2026-12-13 · Green Bot · Intake',
    ]);
    expect(pages.map((p) => p.page)).toEqual([1, 2, 3]);
  });
  it('sorts words into PARTY steps, dev and build, with next steps and the root cause', () => {
    const p = pages.find((x) => x.pageRef === '2026-12-13 · Green Bot · Intake')!;
    expect(p.steps['rapid-prototype']).toEqual(['Widened the roller gap to 4 cm.']);
    expect(p.steps.test).toEqual(['9 of 10 pickups passed.']);
    expect(p.steps['ask-why']).toEqual(['auto intake jammed on nectar']);
    expect(p.dev).toEqual(['auto intake jammed on nectar (Sam)']);
    expect(p.build).toEqual(['Widened the gap, "a lot" (Maya)']);
    expect(p.rootCause).toEqual(['gap too narrow for nectar']);
    expect(p.next).toEqual(['T on the field Thursday']);
    expect(p.partySteps).toBe('R · T · Y');
    expect(p.people).toEqual(['Maya', 'Sam']);
    expect(p.photos).toBe(2);
    expect(p.photoUrls).toEqual(['https://shoptalk.test/api/public/photos/c1/0', 'https://shoptalk.test/api/public/photos/c1/1']);
    expect(JSON.stringify(pages)).not.toContain('Not reviewed yet');
    expect(JSON.stringify(pages)).not.toContain('UNCHECKED AI DRAFT');
  });
  it('lists measurements with their verdict', () => {
    expect(pages[0].measurements).toEqual(['hive: height = 30 in (target 30 ± 0.25 in, pass)']);
    expect(pages[0].partyStepName).toBe('Test & Measure');
  });
});

describe('canvaCsv', () => {
  const csv = canvaCsv(canvaPages(entries, config), config);
  it('starts with a byte-order mark and Canva-friendly column names', () => {
    expect(csv.startsWith('﻿')).toBe(true);
    const head = csv.slice(1).split('\r\n')[0];
    expect(head).toBe(canvaColumns(config).join(','));
    expect(head).toContain('p_notes,a_notes,r_notes,t_notes,y_notes,dev_notes,build_notes');
  });
  it('quotes text with commas, quotes and line breaks', () => {
    expect(csv).toContain('"• Widened the gap, ""a lot"" (Maya)"');
    expect(csv).toContain('"Thursday, December 10, 2026"');
  });
  it('puts photo links in photo_1 … photo_4, and says how many there are', () => {
    const cols = canvaColumns(config);
    expect(cols).toEqual(expect.arrayContaining(['photos', 'photo_1', 'photo_2', 'photo_3', 'photo_4']));
    const rows = csv.slice(1).trim().split('\r\n');
    const green = rows.find((r) => r.includes('Green Bot · Intake'))!.split(',');
    // The row has quoted cells with commas, so read the photo cells from the end (page_ref is last).
    expect(green.slice(-6, -1)).toEqual(['2 photos', 'https://shoptalk.test/api/public/photos/c1/0', 'https://shoptalk.test/api/public/photos/c1/1', '', '']);
  });
  it('says when a page has more photos than columns, or photos that were never stored', () => {
    const many = { ...(entries[1] as Extract<NotebookEntry, { kind: 'capture' }>), photoCount: 7,
      photoUrls: Array.from({ length: 6 }, (_, n) => `https://shoptalk.test/api/public/photos/c1/${n}`) };
    const out = canvaCsv(canvaPages([many], config), config);
    expect(out).toContain('"7 photos, 2 more in ShopTalk, 1 not approved or not uploaded"');
    expect(out).not.toContain('photos/c1/4');
  });
  it('guards formulas but leaves ordinary text alone', () => {
    expect(canvaCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(canvaCell('-5 is too slow')).toBe('-5 is too slow');
    expect(canvaCell('-1+SUM(A1)')).toBe("'-1+SUM(A1)");
    expect(canvaCell(3)).toBe('3');
  });
});

describe('cutting text to fit a Canva text box', () => {
  it('clip cuts at a word and adds …', () => {
    expect(clip('one two three four', 100)).toBe('one two three four');
    const c = clip('alpha beta gamma delta epsilon', 20);
    expect(c.length).toBeLessThanOrEqual(20);
    expect(c).toBe('alpha beta gamma…');
  });
  it('bulletCell keeps one line per item and never runs past the limit', () => {
    expect(bulletCell(['a', 'b'])).toBe('• a\n• b');
    const long = Array.from({ length: 30 }, (_, i) => `note number ${i} with a few more words in it`);
    const cell = bulletCell(long);
    expect(cell.length).toBeLessThanOrEqual(CANVA_CELL_LIMIT);
    expect(cell.endsWith('…')).toBe(true);
    expect(cell.split('\n').every((l) => l.startsWith('• '))).toBe(true);
  });
});

describe('notepadHtml', () => {
  const html = notepadHtml(canvaPages(entries, config), season, config);
  it('has one sheet per practice day with PARTY tabs, and no scripts', () => {
    expect(html.match(/<article class="sheet">/g)).toHaveLength(2);
    expect(html).toContain('Engineering notepad · 2026-2027 BIOBUZZ');
    expect(html.match(/class="tab on"/g)?.length).toBeGreaterThan(0);
    expect(html).not.toMatch(/<script/i);
  });
  it('never shows videos, even when a note has them', () => {
    const withVideo: NotebookEntry[] = [{ ...(entries[1] as Extract<NotebookEntry, { kind: 'capture' }>), videoCount: 1,
      media: [{ kind: 'video', n: 0, approvedAt: '2026-12-14T01:00:00Z' }] }];
    const out = notepadHtml(canvaPages(withVideo, config), season, config) + canvaCsv(canvaPages(withVideo, config), config);
    expect(out).not.toMatch(/video/i);
  });
  it('shows the photos of published notes', () => {
    expect(html).toContain('<img src="https://shoptalk.test/api/public/photos/c1/0" alt="Green Bot Intake, photo 1"');
    expect(html.match(/<img /g)).toHaveLength(2);
  });
  it('escapes words', () => {
    const evil: NotebookEntry[] = [{ ...(entries[1] as Extract<NotebookEntry, { kind: 'capture' }>), note: '<img src=x onerror=alert(1)>', party: null }];
    const out = notepadHtml(canvaPages(evil, config), season, config);
    expect(out).not.toContain('<img src=x');
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
  it('says what to do when nothing is reviewed yet', () => {
    expect(notepadHtml([], season, config)).toContain('Nothing reviewed yet');
  });
});
