import { useEffect, useState } from 'react';
import { errorText, myPoints, teamPoints, type Me, type PublicConfig } from '../api';
import type { BotTotal, MyPoints, TeamPoints } from '../../shared/points';
import { navigate } from '../router';

/** /points: your own points, level, badges and what to try next; then the team's totals by robot and topic. */
export function Points({ config, me }: { config: PublicConfig; me: Me }) {
  const [mine, setMine] = useState<MyPoints | null>(null);
  const [team, setTeam] = useState<TeamPoints | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (me.person) myPoints().then(setMine, (e) => setError(errorText(e)));
    teamPoints().then(setTeam, (e) => setError(errorText(e)));
  }, [me.person]);

  const robotName = (id: string | null) => (id ? (config.robots.find((r) => r.id === id)?.name ?? id) : 'Shared and team-wide');
  const robotColor = (id: string | null) => config.robots.find((r) => r.id === id)?.color ?? '#8a96ad';
  const topicName = (id: string | null) => (id ? (config.subsystems.find((s) => s.id === id)?.name ?? id) : 'General');

  const Bots = ({ bots }: { bots: (BotTotal & { contributors?: string[] })[] }) => (
    <div className="points-bots">
      {bots.map((b) => (
        <div key={b.robotId ?? 'none'} className="points-bot" style={{ borderColor: robotColor(b.robotId) }}>
          <p>
            <span className="dot" style={{ background: robotColor(b.robotId) }} /> <strong>{robotName(b.robotId)}</strong> · {b.points} pts
          </p>
          <ul>
            {b.topics.map((t) => (
              <li key={t.topic ?? 'none'}>
                {topicName(t.topic)} <span className="hint">{t.points}</span>
              </li>
            ))}
          </ul>
          {b.contributors && b.contributors.length > 0 && <p className="hint small">Worked on by {b.contributors.join(', ')}</p>}
        </div>
      ))}
    </div>
  );

  return (
    <main className="alumni points">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <p className="kicker">{config.team.name}</p>
      <h1>Points</h1>
      <p className="hint">
        Points for notes, measurements, PARTY commits, quests and your profile. They show your progress; there's no leaderboard.
      </p>
      {error && <p className="error">{error}</p>}

      {!me.person && (
        <div className="alumni-way-in">
          <p>
            <strong>Want to see yours?</strong> Type your own PIN.
          </p>
          <button onClick={() => navigate(`/unlock?back=${encodeURIComponent('/points')}`)}>Type my PIN</button>
        </div>
      )}

      {mine && (
        <section className="points-mine">
          <div className="points-level">
            <p className="points-big">{mine.points}</p>
            <p>
              <strong>{mine.name}</strong>, you're a <strong>{mine.level.name}</strong>.
              {mine.level.next ? ` ${mine.level.next.needed} more points to ${mine.level.next.name}.` : ' The top level. Nice work!'}
            </p>
          </div>

          {mine.next.length > 0 && (
            <>
              <h2>Try next</h2>
              <ul className="points-next">
                {mine.next.map((n) => (
                  <li key={n.text}>
                    {n.path ? (
                      <button className="link" onClick={() => navigate(n.path!)}>
                        {n.text}
                      </button>
                    ) : (
                      n.text
                    )}
                    {n.points ? <span className="points-plus"> +{n.points}</span> : null}
                  </li>
                ))}
              </ul>
            </>
          )}

          <h2>Badges</h2>
          <ul className="points-badges">
            {mine.badges.map((b) => (
              <li key={b.id} className={b.earned ? 'earned' : ''} title={b.how}>
                <span aria-hidden="true">{b.earned ? '🥕' : '○'}</span> {b.name}
                {!b.earned && <span className="hint small"> {b.how}</span>}
              </li>
            ))}
          </ul>

          {mine.kinds.length > 0 && (
            <>
              <h2>Where your points come from</h2>
              <ul>
                {mine.kinds.map((k) => (
                  <li key={k.kind}>
                    {k.label}: {k.count} <span className="hint">({k.points} pts)</span>
                  </li>
                ))}
              </ul>
              <h2>By robot and topic</h2>
              <Bots bots={mine.bots} />
            </>
          )}
        </section>
      )}

      {team && (
        <section>
          <h2>The team this season</h2>
          <p>
            <strong>{team.points}</strong> points together.
          </p>
          <Bots bots={team.bots} />
          {team.people && (
            <>
              <h3>Each person (mentors only)</h3>
              <p className="hint small">To spot who might like a nudge or a hand. Please don't share it as a ranking.</p>
              <ul>
                {team.people.map((p) => (
                  <li key={p.name}>
                    {p.name}: {p.points} <span className="hint">({p.level})</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </main>
  );
}
