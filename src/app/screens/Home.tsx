import { errorText, signOut, type Me, type PublicConfig } from '../api';
import { GameBanner } from '../components/GameBanner';
import { QueueList } from '../components/QueueList';
import { navigate } from '../router';

export function Home({ config, me }: { config: PublicConfig; me: Me }) {
  return (
    <main>
      <p className="kicker">
        {config.team.name}
        {config.team.number ? ` · ${config.team.program} #${config.team.number}` : ''}
      </p>
      <GameBanner />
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
        <button className="link" onClick={() => navigate('/notebook')}>Notebook</button>
        <button className="link" onClick={() => navigate('/new')}>New entry</button>
        <button className="link" onClick={() => navigate('/measure')}>Measurements</button>
        <button className="link" onClick={() => navigate('/game')}>Game manual</button>
        <button className="link" onClick={() => navigate('/game/reference')}>Quick reference</button>
        <button className="link" onClick={() => navigate('/admin/roster')}>Team roster</button>
        <button className="link" onClick={() => navigate('/admin/qr')}>Print QR labels</button>
        {me.role === 'mentor' && <button className="link" onClick={() => navigate('/admin/listen')}>Practice listener</button>}
      </nav>
      <p className="note">
        {me.role === 'mentor' ? 'Mentor mode is on for this phone. ' : ''}
        <button
          className="link"
          onClick={() => {
            if (confirm('Sign this phone out of the team? You will need the team code again.')) {
              signOut().then(() => location.reload(), (e) => alert(errorText(e)));
            }
          }}
        >
          Sign this phone out
        </button>
      </p>
      <QueueList config={config} />
    </main>
  );
}
