import { describe, expect, it } from 'vitest';
import { qrLabels, STATIONS } from '../src/app/qrlabels';

const robots = [
  { id: 'green', name: 'Green Bot', color: '#3ddc97' },
  { id: 'orange', name: 'Orange Bot', color: '#ff8a3d' },
];
const subsystems = [
  { id: 'intake', name: 'Intake' },
  { id: 'turret', name: 'Turret', robots: ['green'] },
];
const O = 'https://shop.example';

describe('qrLabels', () => {
  it('prints stations first, then each robot and its subsystems', () => {
    const all = qrLabels(robots, subsystems, O);
    expect(all.slice(0, STATIONS.length).map((l) => l.url)).toEqual(STATIONS.map((s) => O + s.path));
    expect(all.slice(STATIONS.length).map((l) => l.url)).toEqual([
      `${O}/capture/green`, `${O}/capture/green/intake`, `${O}/capture/green/turret`,
      `${O}/capture/orange`, `${O}/capture/orange/intake`,
    ]);
  });

  it('prints one robot only, without stations', () => {
    const one = qrLabels(robots, subsystems, O, 'orange');
    expect(one.map((l) => l.subtitle)).toEqual(['Any subsystem', 'Intake']);
  });

  it('prints stations only', () => {
    expect(qrLabels(robots, subsystems, O, 'stations')).toHaveLength(STATIONS.length);
  });
});
