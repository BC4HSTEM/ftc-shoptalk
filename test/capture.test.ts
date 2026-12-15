import { describe, expect, it } from 'vitest';
import teamConfig from '../shoptalk.config.json';
import { loadConfig } from '../src/shared/config/load';
import { parseCapture, sessionDate } from '../src/shared/capture';

const config = loadConfig(teamConfig);
const base = () => ({
  id: '3f0c8a52-6a0b-4b8e-9d0e-1f2a3b4c5d6e',
  robotId: 'green',
  subsystemId: 'intake',
  stepId: 'rapid-prototype',
  authorId: 1,
  capturedAt: '2026-12-11T21:15:00.000Z',
  hasAudio: true,
  photoCount: 1,
});

describe('sessionDate (team time zone)', () => {
  it('11:30pm ET stays on the same practice day', () => {
    // 2026-12-11 23:30 EST = 2026-12-12 04:30 UTC
    expect(sessionDate('2026-12-12T04:30:00Z', 'America/New_York')).toBe('2026-12-11');
  });
  it('12:30am ET belongs to the next day', () => {
    expect(sessionDate('2026-12-12T05:30:00Z', 'America/New_York')).toBe('2026-12-12');
  });
  it('honors offsets sent by the phone', () => {
    expect(sessionDate('2026-12-11T23:30:00-05:00', 'America/New_York')).toBe('2026-12-11');
  });
  it('handles daylight saving time (EDT)', () => {
    // 2026-07-01 23:30 EDT = 2026-07-02 03:30 UTC
    expect(sessionDate('2026-07-02T03:30:00Z', 'America/New_York')).toBe('2026-07-01');
  });
});

describe('parseCapture', () => {
  it('accepts a valid capture and builds the database row', () => {
    const r = parseCapture(base(), config);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.row.session_date).toBe('2026-12-11');
      expect(r.row.has_audio).toBe(1);
      expect(r.row.subsystem_id).toBe('intake');
    }
  });

  it("files an old robot id (an alias) under the robot it now means", () => {
    const r = parseCapture({ ...base(), robotId: 'mentors' }, config);   // a QR label printed before the split
    expect(r.ok && r.row.robot_id).toBe('mentors-green');
  });

  it('subsystem is optional', () => {
    const { subsystemId: _, ...noSub } = base();
    expect(parseCapture(noSub, config).ok).toBe(true);
  });

  it.each([
    [{ robotId: 'purple' }, /unknown robot "purple"/],
    [{ stepId: 'party-time' }, /unknown step "party-time"/],
    [{ subsystemId: 'flux-capacitor' }, /unknown subsystem/],
    [{ id: 'not-a-uuid' }, /^id:/],
    [{ authorId: 0 }, /^authorId:/],
    [{ capturedAt: 'yesterday' }, /^capturedAt:/],
    [{ photoCount: 9 }, /at most 4 photos/],
    [{ hasAudio: false, photoCount: 0 }, /Empty capture/],
  ])('rejects %o', (patch, message) => {
    const r = parseCapture({ ...base(), ...patch }, config);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join('\n')).toMatch(message);
  });

  it('a typed note alone is enough', () => {
    expect(parseCapture({ ...base(), hasAudio: false, photoCount: 0, note: 'Cut the roller gap to 4 cm' }, config).ok).toBe(true);
  });
});
