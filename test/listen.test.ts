import { describe, expect, it } from 'vitest';
import { cleanPiece, formatPractice, isQuiet, practiceKey, rms } from '../src/shared/listen';

describe('practice listener helpers', () => {
  it('measures loudness', () => {
    expect(rms(new Float32Array(0))).toBe(0);
    expect(rms(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5);
  });
  it('skips quiet pieces', () => {
    expect(isQuiet(new Float32Array(16000))).toBe(true);
    expect(isQuiet(Float32Array.from({ length: 16000 }, (_, i) => (i % 2 ? 0.1 : -0.1)))).toBe(false);
  });
  it('drops what Whisper makes up in silence', () => {
    for (const t of ['', ' [BLANK_AUDIO] ', 'Thank you.', '(wind blowing)', '[Music]', ' you ', '♪']) expect(cleanPiece(t)).toBe('');
  });
  it('keeps real talk, tidied', () => {
    expect(cleanPiece('  The intake  jammed again. [BLANK_AUDIO] ')).toBe('The intake jammed again.');
    expect(cleanPiece('Thank you, that fixed the launcher.')).toBe('Thank you, that fixed the launcher.');
  });
  it('formats the practice with times', () => {
    const t = (iso: string) => iso.slice(11, 16);
    expect(
      formatPractice(
        [
          { startedAt: '2026-12-17T18:00:00Z', endedAt: '2026-12-17T18:02:00Z', text: 'One.' },
          { startedAt: '2026-12-17T18:02:00Z', endedAt: '2026-12-17T18:04:00Z', text: 'Two.' },
        ],
        t,
      ),
    ).toBe('[18:00–18:02] One.\n\n[18:02–18:04] Two.');
  });
  it('keys a day by local date', () => {
    expect(practiceKey(new Date(2026, 11, 7, 23, 30))).toBe('listen:2026-12-07');
  });
});
