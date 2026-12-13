import { describe, expect, it } from 'vitest';
import teamConfig from '../shoptalk.config.json';
import { loadConfig } from '../src/shared/config/load';
import { describeMeasurement, parseMeasurement, verdict } from '../src/shared/measurements';
import { buildNotebook, type NotebookEntry } from '../src/shared/notebook';

const config = loadConfig(teamConfig);
const base = {
  id: '6f0c8a52-6a0b-4b8e-9d0e-1f2a3b4c5d6e',
  kind: 'mechanism',
  robotId: 'green',
  subsystemId: 'intake',
  what: 'roller gap',
  value: 4.1,
  unit: 'cm',
  authorId: 1,
  measuredAt: '2026-12-13T21:00:00Z',
};

describe('parseMeasurement', () => {
  it('files a mechanism measurement by season and practice day', () => {
    const r = parseMeasurement({ ...base, target: 4, tolerance: 0.2, stepId: 'test', method: ' calipers ' }, config);
    expect(r.ok && r.row).toMatchObject({ season: '2026-2027', session_date: '2026-12-13', robot_id: 'green', subsystem_id: 'intake', method: 'calipers', element: null });
  });
  it('files a field measurement without a robot, with a lowercase element', () => {
    const r = parseMeasurement({ ...base, kind: 'field', robotId: 'green', element: 'Hive', what: 'height' }, config);
    expect(r.ok && r.row).toMatchObject({ kind: 'field', robot_id: null, subsystem_id: null, element: 'hive' });
  });
  it.each([
    [{ robotId: undefined }, /robotId: Pick the robot/],
    [{ kind: 'field', element: '' }, /element: Name the field element/],
    [{ tolerance: 1 }, /tolerance: A tolerance needs a target/],
    [{ unit: 'furlongs' }, /^unit:/],
    [{ value: 'tall' }, /^value:/],
    [{ robotId: 'purple' }, /unknown robot/],
    [{ what: ' ' }, /what: Say what was measured/],
  ])('rejects %o', (patch, message) => {
    const r = parseMeasurement({ ...base, ...patch }, config);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join('\n')).toMatch(message);
  });
});

describe('verdict', () => {
  it('passes inside the tolerance, fails outside, and needs a target', () => {
    expect(verdict(4.1, 4, 0.2)).toBe('pass');
    expect(verdict(4.3, 4, 0.2)).toBe('fail');
    expect(verdict(4, 4, null)).toBe('pass');
    expect(verdict(4, null, null)).toBeNull();
    expect(describeMeasurement({ value: 4.1, unit: 'cm', target: 4, tolerance: 0.2 })).toBe('4.1 cm (target 4 ± 0.2 cm, pass)');
  });
});

describe('measurements in the notebook', () => {
  const m = (over: Partial<Extract<NotebookEntry, { kind: 'measurement' }>>): NotebookEntry => ({
    kind: 'measurement', id: crypto.randomUUID(), measureKind: 'mechanism', robotId: 'green', subsystemId: 'intake', element: null,
    what: 'gap', value: 4, unit: 'cm', target: null, tolerance: null, method: null, source: null, stepId: 'test', note: null,
    author: 'Maya', at: '2026-12-13T21:00:00Z', ...over,
  });
  it('puts mechanism measurements on the build side and field ones in the field build', () => {
    const [day] = buildNotebook([m({}), m({ measureKind: 'field', robotId: null, subsystemId: null, element: 'hive' })], config);
    expect(day.robots[0].mechanisms[0].build).toHaveLength(1);
    expect(day.field).toEqual([{ element: 'hive', measurements: [expect.objectContaining({ element: 'hive' })] }]);
    expect(day.overview).toBe('1 person logged 2 measurements on Green Bot (intake) and the field build (hive). Steps: Test & Measure ×2.');
  });
});
