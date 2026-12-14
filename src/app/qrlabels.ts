/** The QR labels /admin/qr prints: shop stations, then one per robot and robot × subsystem. */
export type QrLabel = { url: string; title: string; subtitle: string; color: string };

type Robot = { id: string; name: string; color: string };
type Subsystem = { id: string; name: string; robots?: string[] };

/** Labels for places in the shop, not robots: tape them on the laptop cart, the field wall, the notebook table. */
export const STATIONS: { path: string; title: string; subtitle: string }[] = [
  { path: '/', title: 'ShopTalk', subtitle: 'Start here' },
  { path: '/notebook', title: 'Notebook', subtitle: 'Read and check entries' },
  { path: '/new', title: 'New entry', subtitle: 'Type an entry' },
  { path: '/game/reference', title: 'Game', subtitle: 'Quick reference' },
  { path: '/game/ask', title: 'Game', subtitle: 'Ask a rules question' },
];

const STATION_COLOR = '#111a2e';

/** pick: 'all', 'stations', or a robot id. */
export function qrLabels(robots: Robot[], subsystems: Subsystem[], origin: string, pick = 'all'): QrLabel[] {
  const stations = pick === 'all' || pick === 'stations'
    ? STATIONS.map((s) => ({ url: origin + s.path, title: s.title, subtitle: s.subtitle, color: STATION_COLOR }))
    : [];
  const bots = robots
    .filter((r) => pick === 'all' || pick === r.id)
    .flatMap((r) => [
      { url: `${origin}/capture/${r.id}`, title: r.name, subtitle: 'Any subsystem', color: r.color },
      ...subsystems
        .filter((s) => !s.robots || s.robots.includes(r.id))
        .map((s) => ({ url: `${origin}/capture/${r.id}/${s.id}`, title: r.name, subtitle: s.name, color: r.color })),
    ]);
  return [...stations, ...bots];
}
