import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/shared/config/load';
import { configFromForm, starterForm } from '../src/shared/kits';
import { areaFor, judgingHtml, judgingSummary } from '../src/shared/rubric';
import type { NotebookCapture } from '../src/shared/notebook';

const fll = loadConfig(configFromForm(starterForm('FLL', 'Glow Getters', { id: '2026-2027', name: 'BIOGLOW' })));
const note = (over: Partial<NotebookCapture>): NotebookCapture => ({
  kind: 'capture', id: crypto.randomUUID(), robotId: 'robot', subsystemId: null, stepId: 'test', author: 'Zuri',
  at: '2027-01-13T18:00:00Z', track: 'build', note: null, transcript: null, hasAudio: false, photoCount: 0, ...over,
});

describe('FLL kit and judging summary', () => {
  it('a new FLL team starts with three notebooks and 15 placeholder missions', () => {
    expect(fll.robots.map((r) => r.id)).toEqual(['robot', 'innovation', 'core-values']);
    expect(fll.missions).toHaveLength(15);
    expect(fll.missions[2]).toMatchObject({ id: 'm03', code: 'M03', points: null });
  });
  it('files a notebook under its judged area', () => {
    expect(areaFor(fll.robots[0])).toBe('robot-design');
    expect(areaFor(fll.robots[1])).toBe('innovation-project');
    expect(areaFor(fll.robots[2])).toBe('core-values');
  });
  it('puts each PARTY step of a sorted note under its rubric rows, and marks unchecked drafts', () => {
    const areas = judgingSummary(
      [
        note({ missions: ['m03'], party: { steps: { pinpoint: 'The arm missed M03.', 'ask-why': 'Gear slipped; we added a stop.' }, flags: [], model: 'x', checkedBy: 'Zuri' } }),
        note({ robotId: 'innovation', stepId: 'pinpoint', note: 'We interviewed a park ranger.' }),
        note({ robotId: 'core-values', stepId: 'test', note: 'Helped another team fix their wheel.' }),
        note({ party: { steps: { test: 'Ran it 10 times.' }, flags: [], model: 'x', checkedBy: null } }),
      ],
      fll,
    );
    const rd = areas.find((a) => a.area === 'robot-design')!;
    const row = (name: string) => rd.rows.find((r) => r.row === name)!.items.map((i) => i.text);
    expect(row('identify')).toEqual(['The arm missed M03.']);
    expect(row('iterate')).toEqual(['Gear slipped; we added a stop.', 'Ran it 10 times.']);
    expect(row('communicate')).toEqual(['Gear slipped; we added a stop.']);
    expect(rd.rows[0].items[0].missions).toEqual(['M03 Flip the Rock']);
    expect(rd.rows.find((r) => r.row === 'iterate')!.items[1].checked).toBe(false);
    expect(areas.find((a) => a.area === 'innovation-project')!.rows[0].items[0].text).toBe('We interviewed a park ranger.');
    expect(areas.find((a) => a.area === 'core-values')!.rows[0].items.map((i) => i.text)).toEqual(['Helped another team fix their wheel.']);
    const html = judgingHtml(areas, { id: '2026-2027', name: 'BIOGLOW' }, fll);
    expect(html).toContain('Glow Getters: judging summary');
    expect(html).toContain('AI draft, not checked yet');
    expect(judgingHtml(judgingSummary([note({ note: '<script>x</script>' })], fll), { id: 'x', name: 'x' }, fll)).not.toContain('<script>x');
  });
});
