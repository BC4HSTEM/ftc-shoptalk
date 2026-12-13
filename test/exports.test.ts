import { describe, expect, it } from 'vitest';
import teamConfig from '../shoptalk.config.json';
import { loadConfig } from '../src/shared/config/load';
import { csvCell, CSV_COLUMNS, notebookCsv, notebookMarkdown } from '../src/shared/exports';
import { buildNotebook, type NotebookEntry } from '../src/shared/notebook';

const config = loadConfig(teamConfig);
const season = { id: '2026-2027', name: 'BIOBUZZ' };

const entries: NotebookEntry[] = [
  {
    kind: 'commit', sha: 'abc1234def', robotId: 'green', subsystemId: 'intake', area: 'intake', stepId: 'test',
    summary: 'tune roller speed', sections: { problem: 'pollen bounced out', did: 'slowed the roller', result: '9 of 10 stayed in' },
    author: 'Sam', at: '2026-12-13T22:00:00Z', url: 'https://github.com/x/y/commit/abc1234def',
  },
  {
    kind: 'capture', id: 'c1', robotId: 'green', subsystemId: 'intake', stepId: 'rapid-prototype', author: 'Maya',
    at: '2026-12-13T21:00:00Z', track: 'build', note: 'Widened the gap, "a lot"', transcript: null, hasAudio: false, photoCount: 1,
  },
  {
    kind: 'measurement', id: 'm1', measureKind: 'field', robotId: null, subsystemId: null, element: 'hive', what: 'height',
    value: 30, unit: 'in', target: 30, tolerance: 0.25, method: 'tape measure', source: null, stepId: 'test', note: null,
    author: 'Kim', at: '2026-12-13T20:00:00Z',
  },
  {
    kind: 'capture', id: 'c2', robotId: 'orange', subsystemId: null, stepId: 'problem', author: '=cmd',
    at: '2026-12-10T21:00:00Z', track: 'dev', note: '-5 is too slow', transcript: null, hasAudio: false, photoCount: 0,
  },
];
const days = buildNotebook(entries, config);

describe('notebookMarkdown', () => {
  const md = notebookMarkdown(days, season, config);
  it('runs oldest day first with robot, mechanism, Dev and Build headings', () => {
    expect(md).toMatch(/^# BC4HSTEM Partytime \^s · Engineering notebook/);
    expect(md).toContain('Season 2026-2027 · BIOBUZZ');
    expect(md.indexOf('December 10, 2026')).toBeLessThan(md.indexOf('December 13, 2026'));
    expect(md).toMatch(/#### Intake\n\n\*\*Dev\*\*\n\n- \*\*.+\*\* \[T .+\] tune roller speed — Sam \(\[abc1234\]\(https:\/\/github.com\/x\/y\/commit\/abc1234def\)\)\n  - Problem: pollen bounced out/);
    expect(md).toContain('**Build**');
    expect(md).toMatch(/### Field build\n\n#### hive\n\n- .*hive: height = 30 in \(target 30 ± 0.25 in, pass\) — Kim\n  - Method: tape measure/);
  });
});

describe('notebookCsv', () => {
  const csv = notebookCsv(days, config);
  const lines = csv.trim().split('\r\n');
  it('has a header and one row per entry', () => {
    expect(lines[0]).toBe(CSV_COLUMNS.join(','));
    expect(lines).toHaveLength(1 + entries.length);
    expect(lines[1]).toMatch(/^2026-12-10,/);
  });
  it('quotes commas and quotes, and keeps text from running as a formula', () => {
    expect(csv).toContain('"Widened the gap, ""a lot"""');
    expect(csv).toContain(",'=cmd,");
    expect(csv).toContain(",'-5 is too slow,");
    expect(csv).toMatch(/,30,in,30,0.25,pass,/);
  });
  it('csvCell leaves numbers alone, negatives included', () => {
    expect(csvCell(-3)).toBe('-3');
    expect(csvCell(null)).toBe('');
    expect(csvCell('+1')).toBe("'+1");
  });
});
