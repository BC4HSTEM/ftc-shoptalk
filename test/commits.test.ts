import { describe, expect, it } from 'vitest';
import teamConfig from '../shoptalk.config.json';
import { loadConfig } from '../src/shared/config/load';
import { commitToRow, parseMessage, robotForBranch, subsystemForArea } from '../src/shared/commits';
import { seasonFor, seasonIdForDate } from '../src/shared/season';

const config = loadConfig(teamConfig);
const LETTERS = ['P', 'A', 'R', 'T', 'Y'];

const MSG = `R(intake): widen roller gap to 4 cm

Problem: Pollen slipped out on fast turns.
Did: changed the gap constant from 5 to 4 cm and
retuned the roller speed.
Result: 9 of 10 intakes held.
Next: field test.

Co-Authored-By: Someone <x@example.com>`;

describe('parseMessage', () => {
  it('reads the header and sections, joining wrapped lines and stopping at trailers', () => {
    expect(parseMessage(MSG, LETTERS)).toEqual({
      letter: 'R',
      area: 'intake',
      summary: 'widen roller gap to 4 cm',
      sections: {
        problem: 'Pollen slipped out on fast turns.',
        did: 'changed the gap constant from 5 to 4 cm and retuned the roller speed.',
        result: '9 of 10 intakes held.',
        next: 'field test.',
      },
    });
  });
  it('reads a Root cause line on Y commits', () => {
    expect(parseMessage('Y(auto): misses the hive\n\nRoot cause: pod tension too low', LETTERS)?.sections).toEqual({ rootCause: 'pod tension too low' });
  });
  it('drops empty template lines', () => {
    expect(parseMessage('T(leds): check colors\n\nProblem:\nDid: ran the sim\nResult:\nNext:', LETTERS)?.sections).toEqual({ did: 'ran the sim' });
  });
  it('is null for commits that are not PARTY commits', () => {
    expect(parseMessage('fix stuff', LETTERS)).toBeNull();
    expect(parseMessage('X(intake): not a step letter', LETTERS)).toBeNull();
  });
});

describe('robots and subsystems', () => {
  it('takes the robot from bots/<robot>/... branches', () => {
    expect(robotForBranch('bots/green/main', config)).toBe('green');
    expect(robotForBranch('bots/orange/feature/leds', config)).toBe('orange');
    expect(robotForBranch('bots/purple/main', config)).toBeNull();
    expect(robotForBranch('main', config)).toBeNull();
  });
  it("gives each mentor bot its own robot (the team's branchRobots)", () => {
    const branchRobots = (teamConfig.plugins.sources[0] as { branchRobots: Record<string, string> }).branchRobots;
    expect(robotForBranch('bots/mentors/green/main', config, branchRobots)).toBe('mentors-green');
    expect(robotForBranch('bots/mentors/orange/feature/tank', config, branchRobots)).toBe('mentors-orange');
    expect(robotForBranch('bots/mentors/feature/leds', config, branchRobots)).toBe('mentors-green');   // before the split
    expect(robotForBranch('bots/green/main', config, branchRobots)).toBe('green');
  });
  it('lets branchRobots override, with * and ** globs', () => {
    expect(robotForBranch('demo/x', config, { 'demo/**': 'orange' })).toBe('orange');
    expect(robotForBranch('demo/x/y', config, { 'demo/*': 'orange' })).toBeNull();
  });
  it('maps scopes to subsystems by id or alias', () => {
    expect(subsystemForArea('intake', config)).toBe('intake');
    expect(subsystemForArea('auto', config)).toBe('autonomous');
    expect(subsystemForArea('intake/rollers', config)).toBe('intake');
    expect(subsystemForArea('leds', config)).toBe('leds');
    expect(subsystemForArea('signin', config)).toBeNull();
  });
});

describe('seasons', () => {
  it('runs September to August', () => {
    expect(seasonIdForDate('2026-09-01')).toBe('2026-2027');
    expect(seasonIdForDate('2027-08-31')).toBe('2026-2027');
    expect(seasonIdForDate('2027-09-01')).toBe('2027-2028');
  });
  it('uses the configured name for the configured season', () => {
    expect(seasonFor(config, '2026-12-13')).toEqual({ id: '2026-2027', name: 'BIOBUZZ' });
    expect(seasonFor(config, '2027-10-01')).toEqual({ id: '2027-2028', name: '2027-2028' });
  });
});

describe('commitToRow', () => {
  const commit = { sha: 'abc1234', message: MSG, author: 'Alex', timestamp: '2026-12-13T23:30:00-05:00' };
  it('files the commit by practice day, season, robot, subsystem and step', () => {
    const r = commitToRow(commit, 'BC4HSTEM/x', 'bots/green/feature/intake', config);
    expect(r.ok && r.row).toMatchObject({
      robot_id: 'green',
      subsystem_id: 'intake',
      area: 'intake',
      step_id: 'rapid-prototype',
      session_date: '2026-12-13',
      season: '2026-2027',
    });
  });
  it('skips merges and non-PARTY commits with a reason', () => {
    expect(commitToRow({ ...commit, message: "Merge branch 'main'" }, 'r/x', 'main', config)).toMatchObject({ ok: false, reason: 'merge, revert or fixup' });
    expect(commitToRow({ ...commit, message: 'wip' }, 'r/x', 'main', config)).toMatchObject({ ok: false, reason: 'not a PARTY commit' });
  });
});

describe('commit login', () => {
  it('keeps a plain GitHub username and ignores anything else, without refusing the batch', async () => {
    const { IngestSchema } = await import('../src/shared/commits');
    const commit = (login: unknown) => ({ sha: 'abcdef1', message: 'R(intake): x', author: 'A', timestamp: '2026-12-26T00:00:00Z', login });
    const r = IngestSchema.safeParse({ repo: 'a/b', branch: 'main', commits: [commit('ada-bc4h'), commit('github-actions[bot]'), commit('old--name-'), commit(null), commit(undefined)] });
    expect(r.success).toBe(true);
    expect(r.data?.commits.map((c) => c.login)).toEqual(['ada-bc4h', null, null, null, null]);
  });
});
