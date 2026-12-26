import { errorText, lockMentor, signOut, type Me, type PublicConfig } from '../api';
import { AREA_LABELS } from '../../shared/access';
import { GameBanner } from '../components/GameBanner';
import { QueueList } from '../components/QueueList';
import { navigate } from '../router';
import { mentorRobots, teamRobots } from '../../shared/robots';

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
        {teamRobots(config.robots).map((r) => (
          <button key={r.id} style={{ borderColor: r.color }} onClick={() => navigate(`/capture/${r.id}`)}>
            <span className="dot" style={{ background: r.color }} />
            {r.name}
          </button>
        ))}
      </div>
      {mentorRobots(config.robots).length > 0 && (
        <details className="mentor-bots">
          <summary>Mentor code</summary>
          <p className="hint small">Mentors code ahead on mirrors of our robots. Notes about that code go here.</p>
          <div className="links">
            {mentorRobots(config.robots).map((r) => (
              <button key={r.id} className="link" onClick={() => navigate(`/capture/${r.id}`)}>
                <span className="dot" style={{ background: r.color }} /> {r.name}
              </button>
            ))}
          </div>
        </details>
      )}
      <button className="quest-entry" onClick={() => navigate('/quests')}>
        <strong>Quests</strong> <span>coding challenges, the PARTY way{me.person ? ` · ${me.person.name}` : ''}</span>
      </button>
      <button className="points-entry" onClick={() => navigate('/points')}>
        <strong>🥕 Points</strong> <span>{me.person ? `${me.person.name}'s level, badges and what to try next` : 'your level, badges and what to try next'}</span>
      </button>
      <nav className="links">
        <button className="link" onClick={() => navigate('/today')}>Today's notes</button>
        <button className="link" onClick={() => navigate('/notebook')}>Notebook</button>
        <button className="link" onClick={() => navigate('/new')}>New entry</button>
        <button className="link" onClick={() => navigate('/measure')}>Measurements</button>
        <button className="link" onClick={() => navigate('/game')}>Game manual</button>
        <button className="link" onClick={() => navigate('/game/reference')}>Quick reference</button>
        <button className="link" onClick={() => navigate('/team')}>Our team</button>
        <button className="link" onClick={() => navigate('/alumni')}>Alumni</button>
        <button className="link" onClick={() => navigate('/admin/roster')}>Team roster</button>
        <button className="link" onClick={() => navigate('/admin/qr')}>Print QR labels</button>
        <button className="link" onClick={() => navigate('/admin/listen')}>Practice listener</button>
        <button className="link" onClick={() => navigate('/admin/members')}>Team profiles</button>
        <button className="link" onClick={() => navigate('/admin/alumni')}>Alumni entries</button>
      </nav>
      <p className="note">
        {me.role === 'mentor' ? 'Mentor mode is on for this phone. ' : ''}
        {me.role !== 'mentor' && me.areas?.length > 0 && (
          <>
            {me.accessName ? `${me.accessName}'s PIN` : 'A PIN'} is on for this phone: {me.areas.map((a) => AREA_LABELS[a]).join(', ')}.{' '}
            <button className="link" onClick={() => void lockMentor().then(() => location.reload(), (e) => alert(errorText(e)))}>Lock</button>
            {' · '}
          </>
        )}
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
