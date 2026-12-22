import { describe, expect, it } from 'vitest';
import teamConfig from '../shoptalk.config.json';
import { acronym, ConfigError, loadConfig } from '../src/shared/config/load';
import { PRESETS } from '../src/shared/config/presets';

const minimal = () => ({
  team: { name: 'Test Team' },
  process: 'party',
  robots: [{ id: 'bot', name: 'Bot', color: '#123456' }],
  plugins: { auth: [{ type: 'join-code' }] },
});

function problems(raw: unknown): string[] {
  try {
    loadConfig(raw);
  } catch (e) {
    if (e instanceof ConfigError) return e.problems;
    throw e;
  }
  return [];
}

describe('team config', () => {
  it('our shoptalk.config.json is valid and spells PARTY', () => {
    const c = loadConfig(teamConfig);
    expect(acronym(c)).toBe('PARTY');
    expect(c.process.rootCause?.step).toBe('ask-why');
  });

  it('fills safe defaults for a minimal config', () => {
    const c = loadConfig(minimal());
    expect(c.team.timezone).toBe('America/New_York');
    expect(c.plugins.transcriber.type).toBe('browser-whisper');
    expect(c.plugins.summarizer.type).toBe('none');
    expect(c.privacy.cloudAiAllowed).toBe(false);
    expect(c.privacy.audioRetentionHours).toBe(0);
  });

  it('quest branches default to bots/{robot}; a team can set its own layout and role names', () => {
    expect(loadConfig(minimal()).quest).toEqual({ branchRoot: 'bots/{robot}', roleLabels: {} });
    const c = loadConfig({ ...minimal(), quest: { branchRoot: 'robots/{robot}', roleLabels: { media: 'Storyteller' } } });
    expect(c.quest).toEqual({ branchRoot: 'robots/{robot}', roleLabels: { media: 'Storyteller' } });
    expect(problems({ ...minimal(), quest: { branchRoot: 'bots' } }).join()).toContain('{robot}');
    expect(problems({ ...minimal(), robots: [{ id: 'bot', name: 'Bot', color: '#123456', branchRoot: 'bots/../main' }] })).not.toEqual([]);
    expect(problems({ ...minimal(), robots: [{ id: 'bot', name: 'Bot', color: '#123456', branchRoot: 'bots/my bot' }] })).not.toEqual([]);
  });

  it('the IDEAS preset is the five-stage design cycle, one letter per step, ending in a redesign', () => {
    const c = loadConfig({ ...minimal(), process: 'ideas' });
    expect(acronym(c)).toBe('IDEAS');
    expect(new Set(c.process.steps.map((s) => s.letter)).size).toBe(5);   // every commit letter means one step
    expect(c.process.steps.map((s) => s.id)).toEqual(['identify', 'develop', 'engineer', 'assemble', 'study']);
    expect(c.process.loopLabel).toBe('REDESIGN');
  });

  it('every built-in preset is a valid process', () => {
    for (const name of Object.keys(PRESETS)) {
      expect(() => loadConfig({ ...minimal(), process: name })).not.toThrow();
    }
  });

  it('allows repeated acronym letters (Ask-Imagine-Plan-Create-Improve)', () => {
    expect(acronym(loadConfig({ ...minimal(), process: 'aipci' }))).toBe('AIPCI');
  });

  it('accepts a fully custom process', () => {
    const c = loadConfig({
      ...minimal(),
      process: {
        title: 'Build It',
        steps: [
          { id: 'build', letter: 'B', name: 'Build', color: '#000000', description: 'b', prompts: [{ id: 'what', label: 'What' }] },
          { id: 'test', letter: 'T', name: 'Test', color: '#ffffff', description: 't', prompts: [{ id: 'how', label: 'How' }] },
        ],
      },
    });
    expect(acronym(c)).toBe('BT');
  });
});

describe('helpful errors for forking teams', () => {
  it('unknown preset lists the built-in ones', () => {
    expect(problems({ ...minimal(), process: 'partyy' })[0]).toMatch(/unknown preset "partyy".*party/);
  });

  it('duplicate robot ids', () => {
    const p = problems({ ...minimal(), robots: [{ id: 'a', name: 'A', color: '#000000' }, { id: 'a', name: 'B', color: '#000000' }] });
    expect(p.join()).toMatch(/Robot id "a" is used twice/);
  });

  it('subsystem pointing at a robot that does not exist', () => {
    const p = problems({ ...minimal(), subsystems: [{ id: 'arm', name: 'Arm', robots: ['nope'] }] });
    expect(p.join()).toMatch(/Unknown robot "nope"/);
  });

  it('bad color format', () => {
    expect(problems({ ...minimal(), robots: [{ id: 'bot', name: 'Bot', color: 'orange' }] }).join()).toMatch(/hex color/);
  });

  it('rejects a pasted secret VALUE where a secret NAME belongs', () => {
    const p = problems({ ...minimal(), plugins: { auth: [{ type: 'join-code' }], deliveries: [{ type: 'discord', webhookSecret: 'https://discord.com/api/webhooks/123/abc' }] } });
    expect(p.join()).toMatch(/NAME of a Worker secret/);
  });

  it('cloud AI requires explicit privacy approval', () => {
    const p = problems({ ...minimal(), plugins: { auth: [{ type: 'join-code' }], summarizer: { type: 'anthropic' } } });
    expect(p.join()).toMatch(/cloudAiAllowed is false/);
    expect(problems({ ...minimal(), privacy: { cloudAiAllowed: true }, plugins: { auth: [{ type: 'join-code' }], summarizer: { type: 'anthropic' } } })).toEqual([]);
  });

  it('rootCause must point at a real step', () => {
    const custom = structuredClone(PRESETS.party) as { rootCause: { step: string } };
    custom.rootCause.step = 'why';
    expect(problems({ ...minimal(), process: custom }).join()).toMatch(/rootCause.step "why" is not one of the steps/);
  });
});

describe('mentor bots (mirrors)', () => {
  const withRobots = (robots: object[]) => ({ ...minimal(), robots });

  it('our config lists the team robots first and each mentor bot mirrors one', async () => {
    const { mentorRobots, teamRobots } = await import('../src/shared/robots');
    const c = loadConfig(teamConfig);
    expect(teamRobots(c.robots).map((r) => r.id)).toEqual(['orange', 'green']);
    expect(mentorRobots(c.robots).map((r) => [r.id, r.mirrors])).toEqual([['mentors-green', 'green'], ['mentors-orange', 'orange']]);
    expect(c.robots.findIndex((r) => r.mirrors)).toBe(2);   // after the team's robots
  });

  it('a mirror must name a team robot', () => {
    expect(problems(withRobots([{ id: 'bot', name: 'Bot', color: '#123456' }, { id: 'm', name: 'M', color: '#123456', mirrors: 'nope' }])).join()).toMatch(/Unknown robot "nope"/);
    expect(
      problems(withRobots([
        { id: 'bot', name: 'Bot', color: '#123456' },
        { id: 'm', name: 'M', color: '#123456', mirrors: 'bot' },
        { id: 'm2', name: 'M2', color: '#123456', mirrors: 'm' },
      ])).join(),
    ).toMatch(/mentor bot itself/);
    expect(problems(withRobots([{ id: 'm', name: 'M', color: '#123456', mirrors: 'm' }])).join()).toMatch(/at least one team robot/);
  });
});
