import { describe, expect, it } from 'vitest';
import { GAME_REFERENCES, referenceFor, staleSources } from '../src/shared/gameref';

describe('game quick reference', () => {
  const ref = referenceFor('2026-2027')!;
  it('has a reference for this season and none for unknown seasons', () => {
    expect(ref.game).toBe('BIOBUZZ');
    expect(referenceFor('1999-2000')).toBeNull();
  });
  it('gives every card a source section and unique ids', () => {
    for (const r of GAME_REFERENCES) {
      expect(new Set(r.cards.map((c) => c.id)).size).toBe(r.cards.length);
      for (const c of r.cards) {
        expect(c.sources.length).toBeGreaterThan(0);
        for (const s of c.sources) expect(s.path).toMatch(/^\/ftc\/game\/manual-\d\d$/);
      }
    }
  });
  it('flags a card only when Game Watch shows a different version of its section', () => {
    const points = ref.cards.find((c) => c.id === 'points')!;
    expect(staleSources(points, [{ path: '/ftc/game/manual-10', version: 'TU10' }])).toEqual([]);
    expect(staleSources(points, [])).toEqual([]);
    const s = staleSources(points, [{ path: '/ftc/game/manual-10', version: 'TU14' }]);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ now: 'TU14', source: { version: 'TU10' } });
  });
});

describe('card lines', () => {
  it('uses at most one " | " per line (label | value)', () => {
    for (const r of GAME_REFERENCES) for (const c of r.cards) for (const l of c.lines) expect(l.split(' | ').length).toBeLessThanOrEqual(2);
  });
});
