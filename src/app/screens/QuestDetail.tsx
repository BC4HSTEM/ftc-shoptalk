import { useCallback, useEffect, useState } from 'react';
import {
  addTask,
  claimTask,
  editQuest,
  editTask,
  errorText,
  getQuest,
  joinQuest,
  leaveQuest,
  planQuest,
  proposeQuest,
  releaseTask,
  reviewQuest,
  setQuestStatus,
  type Me,
  type PublicConfig,
  type QuestDetail as Detail,
  type QuestTask,
} from '../api';
import { BranchName, CodeBlock, KeyboardBar, signInHere, StatusPill, StepTile } from '../components/QuestBits';
import { navigate } from '../router';
import { describeEvent, eventTone, wrongAccount, type QuestEvent } from '../../shared/questEvents';
import { suggestionDetails, type Suggestion } from '../../shared/questplan';
import { QUEST_ROLES, ROLE_HINTS, roleLabel, TASK_STATUSES, type QuestRole, type TaskStatus } from '../../shared/quest';

const TASK_LABELS: Record<TaskStatus, string> = { open: 'Open', claimed: 'Being coded', review: 'In review', done: 'Done' };

/** One quest: its PARTY write-up, branches, roles, tasks, and (for mentors) review. */
export function QuestDetail({ id, config, me, onMeChanged }: { id: number; config: PublicConfig; me: Me; onMeChanged: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(() => getQuest(id).then(setD, (e) => setError(errorText(e))), [id]);
  useEffect(() => void load(), [load, me.person?.id, me.role]);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!d) {
    return (
      <main className="quests">
        <button className="link" onClick={() => navigate('/quests')}>‹ Quests</button>
        <p className={error ? 'error' : 'hint'}>{error ?? 'Loading…'}</p>
      </main>
    );
  }

  const q = d.quest;
  const robot = config.robots.find((r) => r.id === q.robotId);
  const mentor = me.role === 'mentor';
  const myId = me.person?.id ?? null;
  const isOwner = myId != null && q.ownerId === myId;
  const canEdit = mentor || (isOwner && ['self', 'proposed', 'declined'].includes(q.status));
  const canPlan = mentor || (isOwner && q.kind === 'self');
  const canJoin = myId != null && ((q.kind === 'team' && q.status === 'open') || (q.kind === 'self' && isOwner));
  const myRoles = new Set(q.members.filter((m) => m.personId === myId).map((m) => m.role));
  const labels = config.quest?.roleLabels;

  return (
    <main className="quests">
      <button className="link" onClick={() => navigate('/quests')}>‹ Quests</button>
      <p className="kicker" style={{ color: robot?.color }}>{robot?.name ?? q.robotId}{q.ownerName ? ` · from ${q.ownerName}` : ''}</p>
      <h1>{q.title}</h1>
      <p><StatusPill status={q.status} /></p>
      <KeyboardBar me={me} onChanged={onMeChanged} />
      {error && <p className="error">{error}</p>}

      {q.reviewNote && (
        <div className="coach" style={{ borderColor: '#8fb3ff' }}>
          <strong>Mentor’s note:</strong> {q.reviewNote}
        </div>
      )}

      {editing ? (
        <EditQuest d={d} config={config} onDone={() => setEditing(false)} run={run} />
      ) : (
        <section className="prose">
          <p className="label"><StepTile config={config} index={0} /> {config.process.steps[0]?.name}</p>
          <p className="prose-text">{q.problem}</p>
          {q.plan && (
            <>
              <p className="label"><StepTile config={config} index={1} /> {config.process.steps[1]?.name}</p>
              <p className="prose-text">{q.plan}</p>
            </>
          )}
          <p className="label">Done when</p>
          <p className="prose-text">{q.doneWhen}</p>
          {canEdit && <button className="link" onClick={() => setEditing(true)}>Edit the words</button>}
        </section>
      )}

      {/* The author asks a mentor */}
      {isOwner && (q.status === 'self' || q.status === 'declined') && (
        <div className="quest-actions">
          <button onClick={() => void run(() => proposeQuest(q.id))}>
            {q.status === 'self' ? 'Ask a mentor to bring this to the team' : 'Send it to a mentor again'}
          </button>
        </div>
      )}

      {mentor && <MentorReview d={d} run={run} />}

      <Branches d={d} me={me} />

      <section>
        <h2>Roles</h2>
        {myId == null && !mentor && (
          <p className="hint">
            <button className="link" onClick={signInHere}>Sign in with your PIN</button> to take a role.
          </p>
        )}
        <ul className="roles">
          {QUEST_ROLES.map((role) => {
            const people = q.members.filter((m) => m.role === role);
            const mine = myRoles.has(role);
            return (
              <li key={role}>
                <div className="who">
                  <strong>{roleLabel(role, labels)}</strong> <small>{ROLE_HINTS[role]}</small>
                  <div className="role-people">{people.length ? people.map((p) => p.name).join(', ') : <small>nobody yet</small>}</div>
                </div>
                {canJoin &&
                  (mine ? (
                    <button className="link" onClick={() => void run(() => leaveQuest(q.id, role))}>Step back</button>
                  ) : (
                    <button onClick={() => void run(() => joinQuest(q.id, role as QuestRole))}>Join</button>
                  ))}
              </li>
            );
          })}
        </ul>
      </section>

      <Tasks d={d} me={me} canPlan={canPlan} canJoin={canJoin} garrett={Boolean(config.aiDrafts)} run={run} />
      <QuestActivity d={d} />
    </main>
  );
}

function EditQuest({ d, config, onDone, run }: { d: Detail; config: PublicConfig; onDone: () => void; run: (a: () => Promise<unknown>) => Promise<void> }) {
  const q = d.quest;
  const [title, setTitle] = useState(q.title);
  const [problem, setProblem] = useState(q.problem);
  const [plan, setPlan] = useState(q.plan ?? '');
  const [doneWhen, setDoneWhen] = useState(q.doneWhen);
  return (
    <form
      className="quest-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => editQuest(q.id, { title, problem, plan, doneWhen })).then(onDone);
      }}
    >
      <p className="label">Title</p>
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
      <p className="label"><StepTile config={config} index={0} /> {config.process.steps[0]?.name}</p>
      <textarea rows={4} value={problem} onChange={(e) => setProblem(e.target.value)} maxLength={2000} />
      <p className="label"><StepTile config={config} index={1} /> {config.process.steps[1]?.name}</p>
      <textarea rows={3} value={plan} onChange={(e) => setPlan(e.target.value)} maxLength={4000} />
      <p className="label">Done when</p>
      <textarea rows={2} value={doneWhen} onChange={(e) => setDoneWhen(e.target.value)} maxLength={1000} />
      <p className="hint">The branch name stays the same, so branches already made still match.</p>
      <div className="quest-actions">
        <button type="submit" disabled={!title.trim() || !problem.trim() || !doneWhen.trim()}>Save</button>
        <button type="button" className="secondary" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function MentorReview({ d, run }: { d: Detail; run: (a: () => Promise<unknown>) => Promise<void> }) {
  const q = d.quest;
  const [note, setNote] = useState('');
  if (q.status === 'proposed') {
    return (
      <section className="mentor-review">
        <h2>Review</h2>
        <p className="hint">
          {q.kind === 'self'
            ? `${q.ownerName ?? 'A student'} wants to bring their side quest to the team. Approving makes it an open team quest, and its work may then be merged into team branches.`
            : `${q.ownerName ?? 'A student'} proposed this challenge. Approving opens it for the team.`}
        </p>
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="A note for them (needed to decline: say what would make it a yes)" />
        <div className="quest-actions">
          <button onClick={() => void run(() => reviewQuest(q.id, 'approve', note.trim() || undefined))}>Approve</button>
          <button className="secondary" disabled={!note.trim()} onClick={() => void run(() => reviewQuest(q.id, 'decline', note.trim()))}>Not yet</button>
        </div>
      </section>
    );
  }
  if (q.kind !== 'team') return null;
  return (
    <div className="quest-actions mentor-review">
      {q.status === 'open' && <button onClick={() => void run(() => setQuestStatus(q.id, 'done'))}>Mark done</button>}
      {q.status === 'done' && <button className="secondary" onClick={() => void run(() => setQuestStatus(q.id, 'open'))}>Reopen</button>}
      {q.status !== 'archived' && <button className="secondary" onClick={() => confirm('Archive this quest? It leaves the board.') && void run(() => setQuestStatus(q.id, 'archived'))}>Archive</button>}
      {q.status === 'archived' && <button className="secondary" onClick={() => void run(() => setQuestStatus(q.id, 'open'))}>Bring it back</button>}
    </div>
  );
}

/** Where the work goes, with the exact steps for SourceTree and for the terminal. */
function Branches({ d, me }: { d: Detail; me: Me }) {
  const q = d.quest;
  const mine = d.tasks.filter((t) => t.coderId != null && t.coderId === me.person?.id && t.status !== 'done');
  const isSelf = q.kind === 'self';
  return (
    <section id="branches">
      <h2>Branches</h2>
      <p>
        {isSelf ? 'Your own branch' : 'Quest branch'}: <BranchName name={d.branches.quest} />
      </p>
      <p className="hint">
        {isSelf
          ? `Made from ${d.branches.base}. It stays off team branches until a mentor approves bringing this to the team.`
          : `Nobody codes on it directly: each task has its own branch, made from this one and merged back by pull request. When the quest is done, a mentor merges it into ${d.branches.base}.`}
      </p>
      {isSelf && me.person?.id === q.ownerId && <Steps from={d.branches.base} branch={d.branches.quest} />}
      {mine.map((t) => (
        <div key={t.id} className="my-task">
          <p>
            <strong>Your task “{t.title}”</strong>: <BranchName name={t.branch} />
          </p>
          <Steps from={d.branches.quest} branch={t.branch} />
          <p className="hint">When it works, open a pull request from {t.branch} into {d.branches.quest}.</p>
        </div>
      ))}
      {me.role === 'mentor' && !isSelf && q.status === 'open' && (
        <details className="hint">
          <summary>The quest branch</summary>
          <p>
            GitHub makes <code>{d.branches.quest}</code> from <code>{d.branches.base}</code> by itself, within about 15 minutes
            of the quest opening. If it is not there yet and someone is waiting, make it now:
          </p>
          <CodeBlock code={`git fetch origin\ngit push origin origin/${d.branches.base}:refs/heads/${d.branches.quest}`} />
        </details>
      )}
    </section>
  );
}

function Steps({ from, branch }: { from: string; branch: string }) {
  return (
    <details className="steps-box" open>
      <summary>How to start</summary>
      <p>
        <strong>SourceTree:</strong> Fetch. Under Remotes › origin, right-click <code>{from}</code> › Checkout. Name the new
        branch <code>{branch}</code> and <em>untick</em> “Local branch should track remote branch”, so your pushes never
        land on <code>{from}</code>. Then Push, ticking your branch, so the team can see it.
      </p>
      <p><strong>Terminal:</strong></p>
      <CodeBlock code={`git fetch origin\ngit switch --no-track -c ${branch} origin/${from}\ngit push -u origin ${branch}`} />
    </details>
  );
}

function Tasks({
  d,
  me,
  canPlan,
  canJoin,
  garrett,
  run,
}: {
  d: Detail;
  me: Me;
  canPlan: boolean;
  canJoin: boolean;
  garrett: boolean;
  run: (a: () => Promise<unknown>) => Promise<void>;
}) {
  const q = d.quest;
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [files, setFiles] = useState('');
  const myId = me.person?.id ?? null;
  const shared = (t: QuestTask) => d.overlaps.filter((o) => o.tasks.some((x) => x.taskId === t.id));
  // A quest never waits on a mentor: anyone who may join can add the piece they are about to do, and it is theirs.
  const canAdd = canPlan || canJoin;
  const ownsIt = !canPlan;

  return (
    <section>
      <h2>Tasks</h2>
      {myId == null && me.role !== 'mentor' && q.status === 'open' && (
        <p className="hint start-here">
          <strong>Want to work on this?</strong> <button className="link" onClick={signInHere}>Sign in with your PIN</button> first.
          Then claim a task, or add your own, and this page shows you step by step how to make your branch and start.
        </p>
      )}
      {!d.tasks.length && (
        <p className="hint">
          {canPlan
            ? `Split the quest into pieces one person can code on their own branch.${garrett ? ' Not sure how? Ask Garrett below: you don’t need to know the code.' : ''}`
            : canJoin
              ? 'No tasks yet, and you don’t have to wait for one. Add the piece you’re going to work on below: it’s yours as soon as you add it.'
              : 'No tasks yet.'}
        </p>
      )}
      {d.overlaps.length > 0 && (
        <div className="warn">
          <strong>Heads up: two tasks expect to change the same file.</strong> Agree who goes first, or split the work differently,
          so the merges stay easy.
          <ul>
            {d.overlaps.map((o) => (
              <li key={o.file}>
                <code>{o.file.split('/').pop()}</code>: {o.tasks.map((t) => (t.questId === q.id ? t.title : `${t.title} (another quest)`)).join(', ')}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul className="tasks">
        {d.tasks.map((t) => {
          const mineTask = t.coderId != null && t.coderId === myId;
          return (
            <li key={t.id} className={`task task-${t.status}`}>
              <div className="who">
                <strong>{t.title}</strong> <small>{TASK_LABELS[t.status]}{t.coderName ? ` · ${t.coderName}` : ''}</small>
                {t.details && <p className="task-details">{t.details}</p>}
                {t.files.length > 0 && (
                  <p className="task-files">
                    {t.files.map((f) => (
                      <code key={f} className={shared(t).some((o) => o.file === f) ? 'shared' : ''} title={f}>{f.split('/').pop()}</code>
                    ))}
                  </p>
                )}
                {(mineTask || canPlan) && t.status !== 'done' && <FilesEditor task={t} onSave={(files) => run(() => editTask(q.id, t.id, { files }))} />}
                <TaskBranch task={t} mine={mineTask} quest={d.branches.quest} />
                <EventList events={d.events.filter((e) => e.taskId === t.id).slice(0, 3)} />
              </div>
              <div className="task-buttons">
                {canJoin && t.coderId == null && t.status !== 'done' && <button onClick={() => void run(() => claimTask(q.id, t.id))}>Claim</button>}
                {(mineTask || me.role === 'mentor') && t.coderId != null && t.status !== 'done' && (
                  <button className="link" onClick={() => void run(() => releaseTask(q.id, t.id))}>Let it go</button>
                )}
                {canPlan && (
                  <select value={t.status} onChange={(e) => void run(() => editTask(q.id, t.id, { status: e.target.value as TaskStatus }))}>
                    {TASK_STATUSES.map((s) => (
                      <option key={s} value={s}>{TASK_LABELS[s]}</option>
                    ))}
                  </select>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {garrett && canAdd && <Garrett questId={q.id} ownsIt={ownsIt} run={run} />}
      {canAdd && (
        <form
          className="quest-form add-task"
          onSubmit={(e) => {
            e.preventDefault();
            const list = files.split('\n').map((f) => f.trim()).filter(Boolean);
            void run(() => addTask(q.id, { title, details: details.trim() || undefined, files: list })).then(() => {
              setTitle('');
              setDetails('');
              setFiles('');
            });
          }}
        >
          <p className="label">{ownsIt ? 'Add my task' : 'Add a task'}</p>
          {ownsIt && <p className="hint">Say what you’ll do. It’s yours as soon as you add it, with its own branch.</p>}
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Aim math: turn the camera's CELL into a turret angle" />
          <textarea rows={2} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={4000} placeholder="What to do, in plain words (optional)" />
          <textarea rows={2} value={files} onChange={(e) => setFiles(e.target.value)} placeholder={'Files, only if you already know them (optional), one per line.\nNot sure? Leave it empty: whoever codes it adds them once they start.'} />
          <button type="submit" disabled={!title.trim()}>Add task</button>
        </form>
      )}
    </section>
  );
}

/**
 * A task's branch, saying whose it is and what to do with it, so a copied name never arrives without instructions.
 * The coder's own steps are under Branches; everyone else learns what the name is for.
 */
function TaskBranch({ task, mine, quest }: { task: QuestTask; mine: boolean; quest: string }) {
  if (task.status === 'done') return <small className="hint">Merged into the quest branch. Branch: <code>{task.branch}</code></small>;
  if (mine) {
    return (
      <small className="hint">
        Your branch: <code>{task.branch}</code>. The steps to make it and start are under <a href="#branches">Branches</a> above.
      </small>
    );
  }
  if (task.coderId != null) {
    return (
      <details className="hint task-branch">
        <summary>
          {task.coderName ? `${task.coderName}’s` : 'Their'} branch: <code>{task.branch}</code>
        </summary>
        <p>
          It’s theirs to push to, so don’t commit on it. To look at their work: in SourceTree, Fetch, then find it under
          Remotes › origin (it shows up once they push). To help, ask them to pair, or pick another task.
        </p>
      </details>
    );
  }
  return (
    <small className="hint">
      Whoever claims it works on <code>{task.branch}</code>, made from <code>{quest}</code>. Claim it to get the steps.
    </small>
  );
}

/** The files a task touches, which its coder often only learns once they start. One path per line. */
function FilesEditor({ task, onSave }: { task: QuestTask; onSave: (files: string[]) => Promise<void> }) {
  const [text, setText] = useState(task.files.join('\n'));
  return (
    <details className="hint files-editor">
      <summary>{task.files.length ? 'Change files' : 'Add files (once you know them)'}</summary>
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="TeamCode/src/main/java/…/Intake.java" />
      <button type="button" onClick={() => void onSave(text.split('\n').map((f) => f.trim()).filter(Boolean))}>Save files</button>
    </details>
  );
}

/**
 * "Plan with Garrett": suggested tasks a mentor who has never coded can still hand out and check. Each one says how
 * to see it worked and what to ask the student. Files are guesses from the repo's file names.
 */
function Garrett({ questId, ownsIt, run }: { questId: number; ownsIt: boolean; run: (a: () => Promise<unknown>) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<{ tasks: Suggestion[]; mentorTips?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<number>>(new Set());

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      setPlan(await planQuest(questId));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="garrett-plan">
      <p>
        <button type="button" onClick={() => void ask()} disabled={busy}>
          {busy ? 'Garrett is thinking…' : plan ? 'Ask Garrett again' : 'Plan with Garrett'}
        </button>{' '}
        <small className="hint">
          {ownsIt ? 'Ideas for pieces to work on.' : 'Suggested tasks in plain words, with how to check each one, even if you don’t code.'}
        </small>
      </p>
      {busy && <GarrettThinking />}
      {error && <p className="error">{error}</p>}
      {plan?.mentorTips && !ownsIt && <p className="hint"><strong>Tip:</strong> {plan.mentorTips}</p>}
      {plan && (
        <ol className="suggestions">
          {plan.tasks.map((s, n) => (
            <li key={n}>
              <strong>{s.title}</strong>
              {s.why && <p>{s.why}</p>}
              {s.steps.length > 0 && (
                <ol>
                  {s.steps.map((x, k) => (
                    <li key={k}>{x}</li>
                  ))}
                </ol>
              )}
              {s.files.length > 0 && (
                <p className="task-files">
                  Maybe: {s.files.map((f) => <code key={f} title={f}>{f.split('/').pop()}</code>)}
                </p>
              )}
              {s.check && <p><strong>How to check it:</strong> {s.check}</p>}
              {s.ask.length > 0 && !ownsIt && (
                <div>
                  <strong>Ask the student:</strong>
                  <ul>
                    {s.ask.map((x, k) => (
                      <li key={k}>{x}</li>
                    ))}
                  </ul>
                </div>
              )}
              <button
                type="button"
                disabled={added.has(n)}
                onClick={() =>
                  void run(async () => {
                    await addTask(questId, { title: s.title, details: suggestionDetails(s), files: s.files });
                    setAdded((a) => new Set([...a, n]));
                  })
                }
              >
                {added.has(n) ? 'Added' : ownsIt ? 'Take this one' : 'Add this task'}
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const THINKING_STEPS = [
  'Reading the quest’s problem and Done when…',
  'Looking through the robot code for the files involved…',
  'Splitting it into pieces one student can do…',
  'Writing how to check each one, in plain words…',
  'Thinking of good questions to ask…',
  'Almost there…',
];

/** Shown while Garrett plans (often 20–60 s), so nobody wonders whether anything is happening. */
function GarrettThinking() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const step = THINKING_STEPS[Math.min(Math.floor(seconds / 8), THINKING_STEPS.length - 1)];
  return (
    <div className="garrett-thinking" role="status" aria-live="polite">
      <span className="garrett-carrot" aria-hidden="true">🥕</span>
      <div>
        <strong>Garrett is thinking<span className="dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span></strong>
        <p>{step}</p>
        <small className="hint">{seconds} s · this usually takes under a minute</small>
      </div>
    </div>
  );
}

/** What GitHub saw, newest first: pushes, pull requests, reviews, robot checks. */
function EventList({ events }: { events: QuestEvent[] }) {
  if (!events.length) return null;
  return (
    <ul className="quest-events">
      {events.map((e) => (
        <li key={e.id} className={`event-${eventTone(e)}`}>
          {e.url ? <a href={e.url} target="_blank" rel="noreferrer">{describeEvent(e)}</a> : describeEvent(e)}
          {wrongAccount(e) && (
            <strong className="wrong-account"> · from GitHub account {e.login}, not {e.coderName}’s ({e.coderLogin})</strong>
          )}
          <small>
            {e.login ? ` · ${e.login}` : ''} · {new Date(e.createdAt.replace(' ', 'T') + (e.createdAt.endsWith('Z') ? '' : 'Z')).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          </small>
        </li>
      ))}
    </ul>
  );
}

/** The quest branch's own activity (pushes and pull requests not on a task branch). */
function QuestActivity({ d }: { d: Detail }) {
  const own = d.events.filter((e) => e.taskId == null).slice(0, 8);
  if (!own.length) return null;
  return (
    <section>
      <h2>On GitHub</h2>
      <EventList events={own} />
    </section>
  );
}
