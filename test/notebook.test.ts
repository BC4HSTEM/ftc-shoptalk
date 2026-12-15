import { describe, expect, it } from 'vitest';
import teamConfig from '../shoptalk.config.json';
import { loadConfig } from '../src/shared/config/load';
import { buildNotebook, type NotebookEntry } from '../src/shared/notebook';
import { mechanismsFromProfile, profileTrust } from '../src/shared/profiles';

const config = loadConfig(teamConfig);

const capture = (over: Partial<Extract<NotebookEntry, { kind: 'capture' }>>): NotebookEntry => ({
  kind: 'capture',
  id: crypto.randomUUID(),
  robotId: 'green',
  subsystemId: 'intake',
  stepId: 'rapid-prototype',
  author: 'Maya',
  at: '2026-12-13T21:00:00Z',
  track: 'build',
  note: 'note',
  transcript: null,
  hasAudio: false,
  photoCount: 0,
  ...over,
});
const commit = (over: Partial<Extract<NotebookEntry, { kind: 'commit' }>>): NotebookEntry => ({
  kind: 'commit',
  sha: Math.random().toString(16).slice(2, 10),
  robotId: 'green',
  subsystemId: 'intake',
  area: 'intake',
  stepId: 'test',
  summary: 'tune roller speed',
  sections: {},
  author: 'Sam',
  at: '2026-12-13T22:00:00Z',
  url: null,
  ...over,
});

describe('buildNotebook', () => {
  const days = buildNotebook(
    [
      capture({ photoCount: 2 }),
      capture({ subsystemId: 'launcher', author: 'Zoe', at: '2026-12-13T20:00:00Z' }),
      capture({ track: 'dev', author: 'Sam', at: '2026-12-13T21:30:00Z' }),
      commit({}),
      commit({ robotId: null, subsystemId: 'software', area: 'docs', stepId: 'rapid-prototype' }),
      capture({ robotId: 'mentors-green', subsystemId: null, at: '2026-12-12T20:00:00Z' }),
      // 11:30 pm Eastern is still Dec 13; 00:30 am is Dec 14.
      capture({ at: '2026-12-14T04:30:00Z' }),
      capture({ at: '2026-12-14T05:30:00Z' }),
    ],
    config,
  );

  it('groups by practice day in the team time zone, newest first', () => {
    expect(days.map((d) => d.date)).toEqual(['2026-12-14', '2026-12-13', '2026-12-12']);
  });
  it('orders robots as in the config with shared work last, and mechanisms by config order', () => {
    const d13 = days[1];
    expect(d13.robots.map((r) => r.name)).toEqual(['Green Bot', 'Shared (all robots)']);
    expect(d13.robots[0].mechanisms.map((m) => m.name)).toEqual(['Intake', 'Launcher']);
  });
  it('puts commits and dev notes on the dev side, build notes on the build side, oldest first', () => {
    const intake = days[1].robots[0].mechanisms[0];
    expect(intake.build).toHaveLength(2);
    expect(intake.dev.map((e) => e.kind)).toEqual(['capture', 'commit']);
  });
  it('files entries without a mechanism under General', () => {
    expect(days[2].robots[0].mechanisms[0].name).toBe('General');
  });
  it('writes an overview with counts, robots, mechanisms and steps', () => {
    expect(days[1].counts).toEqual({ notes: 4, commits: 2, photos: 2, measurements: 0, people: 3 });
    expect(days[1].overview).toBe(
      '3 people logged 4 build notes, 2 code commits and 2 photos on Green Bot (intake, launcher) and shared work (software). ' +
        'Steps: Rapid Prototype & Build ×5, Test & Measure ×1.',
    );
    expect(days[2].overview).toMatch(/^1 person logged 1 build note on Mentor Green Bot \(general\)/);
  });
});

describe('robot profiles', () => {
  const profile = {
    id: 'mentors',
    drivetrain: { type: 'mecanum', motorType: 'Gobilda192', motors: { frontLeft: 'fl', frontRight: 'fr' } },
    localizer: { type: 'pinpoint', name: 'odo' },
    mechanisms: [
      { type: 'flywheel', name: 'launcher', motorType: 'RevUltra', flywheel: { gearRatio: 1, wheelDiameterMm: 96 } },
      { type: 'crservo', name: 'windMill', notes: 'feeder' },
      { type: 'servo', name: 'pusher', rangeDegrees: 270 },
      { type: 'led', name: 'leds', led: { color1: '#ff8a3d' } },
      { type: 'motor', name: 'mystery' },
    ],
    balls: { feeder: 'windMill', gate: 'pusher', capacity: 4 },
  };
  const mechs = mechanismsFromProfile(profile, config);
  const byName = (n: string) => mechs.find((m) => m.name === n)!;

  it('finds each mechanism its subsystem by name, alias or game-piece role', () => {
    expect(byName('drivetrain').subsystemId).toBe('drivetrain');
    expect(byName('launcher').subsystemId).toBe('launcher');
    expect(byName('windMill').subsystemId).toBe('feeder');
    expect(byName('pusher').subsystemId).toBe('pusher');
    expect(byName('leds').subsystemId).toBe('leds');
    expect(byName('mystery').subsystemId).toBeNull();
  });
  it('turns settings into readable facts', () => {
    expect(byName('launcher').facts).toEqual([
      ['Motor type', 'RevUltra'],
      ['Flywheel: gear ratio', '1'],
      ['Flywheel: wheel diameter (mm)', '96'],
    ]);
    expect(byName('drivetrain').facts).toContainEqual(['Motor names', 'fl, fr']);
    expect(byName('windMill').notes).toBe('feeder');
  });
  it("trusts a robot's own main branch most", () => {
    expect(profileTrust('bots/green/main', 'green')).toBeGreaterThan(profileTrust('bots/green/feature/x', 'green'));
    expect(profileTrust('bots/green/feature/x', 'green')).toBeGreaterThan(profileTrust('main', 'green'));
    expect(profileTrust('main', 'green')).toBeGreaterThan(profileTrust('bots/orange/main', 'green'));
    // A mentor bot's main, named by branchRobots, beats its feature branches.
    expect(profileTrust('bots/mentors/orange/main', 'mentors-orange', 'mentors-orange')).toBe(3);
    expect(profileTrust('bots/mentors/orange/feature/x', 'mentors-orange', 'mentors-orange')).toBe(2);
    expect(profileTrust('bots/mentors/green/main', 'mentors-orange', 'mentors-green')).toBe(0);
  });
});
