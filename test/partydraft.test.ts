import { describe, expect, it } from 'vitest';
import rawConfig from '../shoptalk.config.json';
import { loadConfig } from '../src/shared/config/load';
import { draftPrompt, draftSource, parseDraft, spokenToDigits, unsupportedNumbers } from '../src/shared/partydraft';

const steps = loadConfig(rawConfig).process.steps;

describe('PARTY draft', () => {
  it('asks for every step by id, with the official names', () => {
    const p = draftPrompt(steps);
    for (const s of steps) expect(p).toContain(`"${s.id}":""`);
    expect(p).toContain('Pinpoint the Problem');
    expect(p).toMatch(/Never invent numbers/);
  });
  it('reads plain JSON, fenced JSON and letter keys', () => {
    const ids = steps.map((s) => s.id);
    const plain = parseDraft(JSON.stringify({ [ids[0]]: 'Intake jams.', [ids[3]]: '9 of 10 went through.' }), steps)!;
    expect(plain[ids[0]]).toBe('Intake jams.');
    expect(plain[ids[1]]).toBe('');
    const fenced = parseDraft('```json\n{"P":"Shots land short."}\n```', steps)!;
    expect(fenced[ids[0]]).toBe('Shots land short.');
  });
  it('rejects answers that are not the JSON asked for', () => {
    expect(parseDraft('Sorry, I cannot help.', steps)).toBeNull();
    expect(parseDraft('{"P": ', steps)).toBeNull();
    expect(parseDraft('{"other":"x"}', steps)).toBeNull();
  });
  it('flags numbers the builder never said', () => {
    const src = 'flywheel at 2,800 rpm dropped to 2300; made 7 of 10';
    expect(unsupportedNumbers({ a: '2800 rpm fell to 2300.', b: '7 of 10 shots.' }, src)).toEqual([]);
    expect(unsupportedNumbers({ a: 'Made 9 of 10 at 3000 rpm.' }, src)).toEqual(['9', '3000']);
  });
  it('counts spoken numbers as said', () => {
    expect(spokenToDigits('ran ten balls and nine went through, twenty-five left, a hundred tries')).toBe('ran 10 balls and 9 went through, 25 left, 100 tries');
    expect(unsupportedNumbers({ t: 'Ran 10 balls: 9 went through.' }, 'we ran ten balls and nine went through')).toEqual([]);
  });
  it('drafts from the typed note and the voice words', () => {
    expect(draftSource(' gap 4 cm ', null)).toBe('gap 4 cm');
    expect(draftSource('typed', 'spoken')).toBe('typed\nspoken');
    expect(draftSource(null, '  ')).toBe('');
  });
});
