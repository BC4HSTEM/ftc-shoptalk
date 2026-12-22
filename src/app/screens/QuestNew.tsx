import { useState } from 'react';
import { createQuest, errorText, type Me, type PublicConfig } from '../api';
import { KeyboardBar, StepTile } from '../components/QuestBits';
import { navigate } from '../router';
import { mentorRobots, teamRobots } from '../../shared/robots';
import type { QuestKind } from '../../shared/quest';

/**
 * Write a challenge the PARTY way, in plain words, before any code: the problem (P), ideas (A, optional), and what
 * counts as done. A mentor's challenge opens right away; a student's goes to a mentor, or stays theirs as a self
 * challenge.
 */
export function QuestNew({ config, me, onMeChanged }: { config: PublicConfig; me: Me; onMeChanged: () => void }) {
  const params = new URLSearchParams(location.search);
  const mentor = me.role === 'mentor';
  const kind: QuestKind = !mentor && params.get('kind') === 'self' ? 'self' : 'team';
  const robots = mentor ? [...teamRobots(config.robots), ...mentorRobots(config.robots)] : teamRobots(config.robots);
  const [robotId, setRobotId] = useState(() => robots.find((r) => r.id === params.get('robot'))?.id ?? robots[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [problem, setProblem] = useState('');
  const [plan, setPlan] = useState('');
  const [doneWhen, setDoneWhen] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const heading = mentor ? 'Post a challenge' : kind === 'self' ? 'Start a self challenge' : 'Propose a challenge';
  const intro = mentor
    ? 'It opens for the team right away. Then split it into tasks so several students can work on it at once.'
    : kind === 'self'
      ? 'Explore an idea of your own. Only you and mentors see it, and it stays on its own branch. When you’re ready, ask a mentor to bring it to the team.'
      : 'A mentor reads it and opens it for the team, or sends it back with a note.';
  const ready = title.trim() && problem.trim() && doneWhen.trim() && robotId;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const r = await createQuest({ kind, robotId, title, problem, plan: plan.trim() || undefined, doneWhen });
      navigate(`/quests/${r.id}`);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <main className="quests">
      <button className="link" onClick={() => navigate('/quests')}>‹ Quests</button>
      <h1>{heading}</h1>
      <KeyboardBar me={me} onChanged={onMeChanged} />
      <p className="hint">{intro} Words first, code later.</p>
      <form
        className="quest-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="label">Robot</p>
        <div className="chips">
          {robots.map((r) => (
            <button type="button" key={r.id} className={`chip${robotId === r.id ? ' on' : ''}`} onClick={() => setRobotId(r.id)}>
              {r.name}
            </button>
          ))}
        </div>

        <p className="label">Title</p>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Turret aims at the CELL the camera sees" />

        <p className="label"><StepTile config={config} index={0} /> {config.process.steps[0]?.name ?? 'The problem'}</p>
        <textarea rows={4} value={problem} onChange={(e) => setProblem(e.target.value)} maxLength={2000} placeholder="What is wrong or missing? Who notices it, and when?" />

        <p className="label"><StepTile config={config} index={1} /> {config.process.steps[1]?.name ?? 'Ideas'} <span className="hint">(optional)</span></p>
        <textarea rows={3} value={plan} onChange={(e) => setPlan(e.target.value)} maxLength={4000} placeholder="Ideas, files to look at, things to try first" />

        <p className="label">Done when</p>
        <textarea rows={2} value={doneWhen} onChange={(e) => setDoneWhen(e.target.value)} maxLength={1000} placeholder="How a tester can tell it works, e.g. in the simulator both intake wheels show green" />

        <button type="submit" className="send-quest" disabled={!ready || busy}>
          {busy ? 'Saving…' : mentor ? 'Post it' : kind === 'self' ? 'Start it' : 'Send to a mentor'}
        </button>
        {error && <p className="error">{error}</p>}
      </form>
    </main>
  );
}
