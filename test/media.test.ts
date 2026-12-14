import { describe, expect, it } from 'vitest';
import { isWebKitOnly, pickAudioType } from '../src/app/media';

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36';
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36';
const all = () => true;

describe('pickAudioType', () => {
  it('records mp4 on iPhone (Safari or Chrome), even when webm is offered', () => {
    expect(isWebKitOnly(IPHONE_SAFARI)).toBe(true);
    expect(pickAudioType(IPHONE_SAFARI, all)).toBe('audio/mp4');
    expect(pickAudioType(IPHONE_CHROME, all)).toBe('audio/mp4');
  });
  it('keeps webm/opus on Chrome', () => {
    expect(pickAudioType(ANDROID_CHROME, all)).toBe('audio/webm;codecs=opus');
    expect(pickAudioType(MAC_CHROME, all)).toBe('audio/webm;codecs=opus');
  });
  it('falls back to whatever is supported', () => {
    expect(pickAudioType(IPHONE_SAFARI, (t) => t === 'audio/webm')).toBe('audio/webm');
    expect(pickAudioType(MAC_CHROME, () => false)).toBeUndefined();
  });
});
