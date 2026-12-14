import { describe, expect, it } from 'vitest';
import { fromBytes, toBytes, toBytesOrKeep } from '../src/app/queue';

describe('recordings and photos stored as bytes (Safari loses Blobs kept in IndexedDB)', () => {
  it('round-trips bytes and type', async () => {
    const stored = await toBytes(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp4' }));
    expect(stored.bytes).toBeInstanceOf(ArrayBuffer);
    const back = fromBytes(stored);
    expect(back.type).toBe('audio/mp4');
    expect([...new Uint8Array(await back.arrayBuffer())]).toEqual([1, 2, 3]);
  });
  it('returns older Blob entries as they are', () => {
    const b = new Blob(['x']);
    expect(fromBytes(b)).toBe(b);
  });
  it('keeps a Blob that cannot be read instead of failing the save', async () => {
    const lost = new Blob(['x']);
    lost.arrayBuffer = () => Promise.reject(new DOMException('The object can not be found here.', 'NotFoundError'));
    expect(await toBytesOrKeep(lost)).toBe(lost);
  });
});
