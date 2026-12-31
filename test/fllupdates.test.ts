import { describe, expect, it } from 'vitest';
import { findUpdates, forScreen } from '../src/worker/fllupdates';

describe('FLL Challenge Updates', () => {
  it("finds the link on FIRST's page", () => {
    const html = '<li><a href="https://firstinspires.blob.core.windows.net/fll/challenge/2026-27/fll-challenge-bioglow-updates.pdf" rel="noopener" target="_blank">Challenge Updates (updated 10/14/26)</a></li>';
    expect(findUpdates(html)).toEqual({ url: 'https://firstinspires.blob.core.windows.net/fll/challenge/2026-27/fll-challenge-bioglow-updates.pdf', updated: '10/14/26' });
  });
  it('makes a relative link absolute and refuses anything but https', () => {
    expect(findUpdates('<a href="/files/updates.pdf">Challenge Updates (updated 1/5/27)</a>')?.url).toBe('https://www.firstinspires.org/files/updates.pdf');
    expect(findUpdates('<a href="javascript:alert(1)">Challenge Updates (updated 1/5/27)</a>')).toBeNull();
    expect(findUpdates('<a href="x.pdf">Robot Game Rulebook</a>')).toBeNull();
  });
  it('is new for three weeks', () => {
    const u = { url: 'https://x/y.pdf', updated: '1/5/27', changedAt: '2027-01-06T00:00:00Z', checkedAt: '2027-01-06T00:00:00Z' };
    expect(forScreen(u, new Date('2027-01-20T00:00:00Z'))?.isNew).toBe(true);
    expect(forScreen(u, new Date('2027-02-01T00:00:00Z'))?.isNew).toBe(false);
    expect(forScreen(null)).toBeNull();
  });
});
