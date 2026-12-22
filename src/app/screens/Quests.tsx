import { useCallback, useEffect, useState } from 'react';
import { errorText, listQuests, type Me, type PublicConfig, type QuestCard } from '../api';
import { KeyboardBar, StatusPill } from '../components/QuestBits';
import { navigate } from '../router';
import { mentorRobots, teamRobots } from '../../shared/robots';
import { QUEST_ROLES, roleLabel, type QuestStatus } from '../../shared/quest';

const ROBOT_KEY = 'shoptalk.quest.robot';

/** The quest board: what the team is working on, what is waiting for a mentor, and each student's own challenges. */
export function Quests({ config, me, onMeChanged }: { config: PublicConfig; me: Me; onMeChanged: () => void }) {
  const [robot, setRobot] = useState<string>(() => localStorage.getItem(ROBOT_KEY) ?? '');
  const [quests, setQuests] = useState<QuestCard[] | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mentor = me.role === 'mentor';
  const myId = me.person?.id ?? null;

  const load = useCallback(() => {
    setError(null);
    listQuests(robot || undefined).then(setQuests, (e) => setError(errorText(e)));
  }, [robot]);
  useEffect(load, [load, me.person?.id, me.role]);

  const pick = (id: string) => {
    setRobot(id);
    localStorage.setItem(ROBOT_KEY, id);
  };
  const robots = mentor ? [...teamRobots(config.robots), ...mentorRobots(config.robots)] : teamRobots(config.robots);
  const of = (...s: QuestStatus[]) => (quests ?? []).filter((q) => s.includes(q.status));

  const waiting = of('proposed');
  const open = of('open');
  const mineSelf = of('self').filter((q) => mentor || q.ownerId === myId);
  const mineDeclined = of('declined').filter((q) => mentor || q.ownerId === myId);
  const done = of('done');

  return (
    <main className="quests">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <p className="kicker">{config.team.name}</p>
      <h1>Quests</h1>
      <KeyboardBar me={me} onChanged={onMeChanged} />

      <div className="chips robot-chips">
        <button className={`chip${robot === '' ? ' on' : ''}`} onClick={() => pick('')}>All robots</button>
        {robots.map((r) => (
          <button key={r.id} className={`chip${robot === r.id ? ' on' : ''}${r.mirrors ? ' mentor-chip' : ''}`} onClick={() => pick(r.id)}>
            <span className="dot" style={{ background: r.color, display: 'inline-block', marginRight: 6 }} />
            {r.name}
          </button>
        ))}
      </div>

      <div className="quest-actions">
        {mentor ? (
          <button onClick={() => navigate(`/quests/new?kind=team${robot ? `&robot=${robot}` : ''}`)}>Post a challenge</button>
        ) : (
          <>
            <button onClick={() => navigate(`/quests/new?kind=team${robot ? `&robot=${robot}` : ''}`)}>Propose a challenge</button>
            <button className="secondary" onClick={() => navigate(`/quests/new?kind=self${robot ? `&robot=${robot}` : ''}`)}>Start a self challenge</button>
          </>
        )}
      </div>

      {error && <p className="error">{error}</p>}
      {!quests && !error && <p className="hint">Loading…</p>}

      {quests && (
        <>
          {mentor && <Section title="Waiting for a mentor" hint="Students’ proposals. Open one to approve it or send it back with a note." quests={waiting} config={config} />}
          {!mentor && waiting.some((q) => q.ownerId === myId) && (
            <Section title="Your proposals" hint="A mentor will look at these." quests={waiting.filter((q) => q.ownerId === myId)} config={config} />
          )}
          <Section
            title="Open quests"
            hint="Pick one and accept it as a coder, tester, reviewer or media."
            quests={open}
            config={config}
            empty={mentor ? 'No open quests. Post a challenge to start one.' : 'No open quests yet. Propose one!'}
          />
          {(mentor || myId != null) && (
            <Section
              title={mentor ? 'Self challenges' : 'Your self challenges'}
              hint={mentor ? 'Students exploring on their own. Only the author and mentors see these.' : 'Yours to explore. Only you and mentors can see them.'}
              quests={[...mineDeclined, ...mineSelf]}
              config={config}
              empty={mentor ? undefined : 'None yet. Try an idea of your own: it stays off team branches until a mentor says yes.'}
            />
          )}
          {done.length > 0 && (
            <>
              <button className="link" onClick={() => setShowDone((v) => !v)}>{showDone ? 'Hide' : 'Show'} finished quests ({done.length})</button>
              {showDone && <Section title="Done" quests={done} config={config} />}
            </>
          )}
        </>
      )}
    </main>
  );
}

function Section({ title, hint, quests, config, empty }: { title: string; hint?: string; quests: QuestCard[]; config: PublicConfig; empty?: string }) {
  if (!quests.length && !empty) return null;
  return (
    <section className="quest-section">
      <h2>{title}</h2>
      {hint && <p className="hint">{hint}</p>}
      {quests.length ? (
        <ul className="quest-list">
          {quests.map((q) => (
            <li key={q.id}>
              <Card q={q} config={config} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">{empty}</p>
      )}
    </section>
  );
}

function Card({ q, config }: { q: QuestCard; config: PublicConfig }) {
  const robot = config.robots.find((r) => r.id === q.robotId);
  const labels = config.quest?.roleLabels;
  return (
    <button className="quest-card" style={{ borderColor: robot?.color }} onClick={() => navigate(`/quests/${q.id}`)}>
      <span className="quest-card-head">
        <span className="dot" style={{ background: robot?.color }} />
        <strong>{q.title}</strong>
        <StatusPill status={q.status} />
      </span>
      <span className="quest-problem">{q.problem}</span>
      <span className="quest-meta">
        {robot?.name ?? q.robotId}
        {q.taskCount > 0 && ` · ${q.tasksDone}/${q.taskCount} tasks done`}
        {q.ownerName && ` · from ${q.ownerName}`}
      </span>
      {q.members.length > 0 && (
        <span className="quest-people">
          {QUEST_ROLES.map((role) => {
            const names = q.members.filter((m) => m.role === role).map((m) => m.name);
            return names.length ? <span key={role} className="person-chip">{roleLabel(role, labels)}: {names.join(', ')}</span> : null;
          })}
        </span>
      )}
    </button>
  );
}
