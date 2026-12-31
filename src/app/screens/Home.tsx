import { errorText, lockMentor, signOut, type Me, type PublicConfig } from '../api';
import { AREA_LABELS } from '../../shared/access';
import { GameBanner } from '../components/GameBanner';
import { QueueList } from '../components/QueueList';
import { navigate } from '../router';
import { mentorRobots, teamRobots } from '../../shared/robots';
import { TeamBadge } from '../components/TeamBadge';

export function Home({ config, me }: { config: PublicConfig; me: Me }) {
  const features = config.features ?? { quests: true, gameWatch: true };
  return (
    <main>
      <header className="home-team">
        <TeamBadge team={{ name: config.team.name, number: config.team.number ?? null, program: config.team.program, logo: config.team.logo ?? null, colors: config.team.colors ?? null }} small />
        <span className="shoptalk-mark">ShopTalk</span>
      </header>
      {features.gameWatch && <GameBanner />}
      {config.challengeUpdates && (
        <a className={`fll-updates${config.challengeUpdates.isNew ? ' new' : ''}`} href={config.challengeUpdates.url} target="_blank" rel="noopener noreferrer">
          <strong>{config.challengeUpdates.isNew ? '📣 New ' : ''}Challenge Updates from FIRST</strong>
          <span>Updated {config.challengeUpdates.updated}. Robot game rule changes: read them before you plan a mission.</span>
        </a>
      )}
      <h1>Which {(config.words?.robot ?? 'robot').toLowerCase()}?</h1>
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
      {features.quests && (
        <button className="quest-entry" onClick={() => navigate('/quests')}>
          <strong>Quests</strong> <span>coding challenges, the PARTY way{me.person ? ` · ${me.person.name}` : ''}</span>
        </button>
      )}
      <button className="points-entry" onClick={() => navigate('/points')}>
        <strong>🥕 Points</strong> <span>{me.person ? `${me.person.name}'s level, badges and what to try next` : 'your level, badges and what to try next'}</span>
      </button>
      <nav className="links">
        <button className="link" onClick={() => navigate('/today')}>Today's notes</button>
        <button className="link" onClick={() => navigate('/notebook')}>Notebook</button>
        <button className="link" onClick={() => navigate('/new')}>New entry</button>
        <button className="link" onClick={() => navigate('/measure')}>Measurements</button>
        {features.gameWatch && <button className="link" onClick={() => navigate('/game')}>Game manual</button>}
        {features.gameWatch && <button className="link" onClick={() => navigate('/game/reference')}>Quick reference</button>}
        <button className="link" onClick={() => navigate('/team')}>Our team</button>
        <button className="link" onClick={() => navigate('/alumni')}>Alumni</button>
        <button className="link" onClick={() => navigate('/admin/roster')}>Team roster</button>
        <button className="link" onClick={() => navigate('/admin/qr')}>Print QR labels</button>
        <button className="link" onClick={() => navigate('/admin/listen')}>Practice listener</button>
        <button className="link" onClick={() => navigate('/admin/members')}>Team profiles</button>
        {me.admin && <button className="link" onClick={() => navigate('/admin/alumni')}>Alumni entries</button>}
        {me.admin && <button className="link" onClick={() => navigate('/admin/teams')}>Teams</button>}
        {!me.person && me.role !== 'mentor' && <button className="link" onClick={() => navigate('/unlock?back=/')}>Sign in with my PIN</button>}
      </nav>
      <p className="note">
        {me.role === 'mentor' ? (me.admin ? 'Program admin mode is on for this device. ' : `${me.person?.name ?? 'A mentor'} is signed in as a mentor. `) : ''}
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
