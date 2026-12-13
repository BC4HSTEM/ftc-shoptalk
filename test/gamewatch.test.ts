import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeChange, diffGameItems, MIN_ITEMS, parseDate, parseGamePage } from '../src/shared/gamewatch';

const PAGE = 'https://ftc-resources.firstinspires.org/ftc/game';
const html = readFileSync(new URL('./fixtures/ftc-game-page.html', import.meta.url), 'utf8');
const items = parseGamePage(html, PAGE);

describe('parseGamePage', () => {
  it('reads the manual, each section and each team update with versions and dates', () => {
    expect(items.length).toBeGreaterThan(MIN_ITEMS);
    expect(items.find((i) => i.path === '/ftc/game/manual-11')).toEqual({
      path: '/ftc/game/manual-11',
      url: 'https://ftc-resources.firstinspires.org/ftc/game/manual-11',
      title: 'Section 11: Game Rules (G)',
      group: 'Manual Sections',
      version: 'TU13',
      updated: '2026-12-11',
    });
    expect(items.find((i) => i.path === '/ftc/game/tu-00')).toMatchObject({ group: 'Team Updates', version: 'TU00 - v2', updated: '2026-09-17' });
    expect(items.find((i) => i.path === '/ftc/game/manual')).toMatchObject({ title: 'BIOBUZZ™ Competition Manual', group: 'Competition Manual' });
  });
  it('skips translations and links that repeat another item', () => {
    expect(items.some((i) => /translation/i.test(i.group))).toBe(false);
    expect(items.some((i) => /tu-latest|tu-combined|cm-html/.test(i.path))).toBe(false);
    expect(new Set(items.map((i) => i.path)).size).toBe(items.length);
  });
  it('returns nothing for a page in another shape', () => {
    expect(parseGamePage('<html><body>Maintenance</body></html>', PAGE)).toEqual([]);
  });
});

describe('diffGameItems', () => {
  it('finds new team updates and changed sections, and ignores dropped links', () => {
    const before = items.filter((i) => i.path !== '/ftc/game/tu-13').map((i) => (i.path === '/ftc/game/manual-11' ? { ...i, version: 'TU12', updated: '2026-12-03' } : i));
    const changes = diffGameItems([...before, { path: '/ftc/game/old', version: 'V1', updated: null }], items);
    expect(changes.map((c) => [c.path, c.kind])).toEqual([
      ['/ftc/game/manual-11', 'updated'],
      ['/ftc/game/tu-13', 'new'],
    ]);
    expect(describeChange(changes[0])).toBe('Changed: Section 11: Game Rules (G), TU12 → TU13 (Dec 11, 2026)');
    expect(describeChange(changes[1])).toBe('New: Team Update 13 (Dec 10, 2026)');
    expect(diffGameItems(items, items)).toEqual([]);
  });
});

describe('parseDate', () => {
  it('reads the page’s dates', () => {
    expect(parseDate('Dec 10, 2026')).toBe('2026-12-10');
    expect(parseDate('Sept 9, 2026')).toBe('2026-09-09');
    expect(parseDate('soon')).toBeNull();
  });
});
