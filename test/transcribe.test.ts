import { describe, expect, it } from 'vitest';
import { mixAndResample } from '../src/app/transcribe';

describe('mixAndResample (fallback when a phone refuses a 16 kHz audio context)', () => {
  it('mixes channels to mono', () => {
    expect([...mixAndResample([new Float32Array([1, 0]), new Float32Array([0, 1])], 16000, 16000)]).toEqual([0.5, 0.5]);
  });
  it('turns 48 kHz into 16 kHz: one third the samples, same shape', () => {
    const n = 48000;
    const ramp = Float32Array.from({ length: n }, (_, i) => i / n);
    const out = mixAndResample([ramp], 48000, 16000);
    expect(out.length).toBe(16000);
    expect(out[8000]).toBeCloseTo(0.5, 3);
  });
  it('never returns an empty buffer', () => {
    expect(mixAndResample([new Float32Array(0)], 44100, 16000).length).toBe(1);
  });
});
