import type { PublicConfig } from '../api';
import { QueueList } from '../components/QueueList';
import { navigate } from '../router';

export function Home({ config }: { config: PublicConfig }) {
  return (
    <main>
      <p className="kicker">
        {config.team.name}
        {config.team.number ? ` · ${config.team.program} #${config.team.number}` : ''}
      </p>
      <h1>Which robot?</h1>
      <div className="robot-picker">
        {config.robots.map((r) => (
          <button key={r.id} style={{ borderColor: r.color }} onClick={() => navigate(`/capture/${r.id}`)}>
            <span className="dot" style={{ background: r.color }} />
            {r.name}
          </button>
        ))}
      </div>
      <nav className="links">
        <button className="link" onClick={() => navigate('/today')}>Today's notes</button>
        <button className="link" onClick={() => navigate('/admin/qr')}>Print QR labels</button>
      </nav>
      <QueueList config={config} />
    </main>
  );
}
