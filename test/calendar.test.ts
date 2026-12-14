import { describe, expect, it } from 'vitest';
import { monthGrid, monthOf, monthTitle } from '../src/app/calendar';

describe('monthGrid', () => {
  it('starts December 2026 on a Tuesday and fills whole weeks', () => {
    const g = monthGrid('2026-12');
    expect(g[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    expect(g.every((w) => w.length === 7)).toBe(true);
    expect(g.flat().filter(Boolean)).toHaveLength(31);
    expect(g.at(-1)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null]);
  });
  it('handles February in a leap year', () => {
    expect(monthGrid('2028-02').flat().filter(Boolean).at(-1)).toBe('2028-02-29');
  });
  it('names months', () => {
    expect(monthOf('2026-12-13')).toBe('2026-12');
    expect(monthTitle('2026-12')).toBe('December 2026');
  });
});
