import { useCallback, useEffect, useState } from 'react';
import {
  addPerson,
  adminRoster,
  adminSessions,
  endSession,
  errorText,
  giveMentorPin,
  lockMentor,
  resetPersonPin,
  setStartingPin,
  startingPinSet,
  updatePerson,
  type AdminPerson,
  type PhoneSession,
} from '../api';
import type { Role } from '../../shared/roster';
import { AREA_HINTS, AREA_LABELS, AREAS, type Area } from '../../shared/access';
import { navigate } from '../router';

/** Mentors: who can be picked on the capture screen, and which phones have joined. */
export function AdminRoster({ onLocked }: { onLocked: () => void }) {
  const [people, setPeople] = useState<AdminPerson[]>([]);
  const [shownPin, setShownPin] = useState<{ name: string; pin: string } | null>(null);
  const [sessions, setSessions] = useState<PhoneSession[]>([]);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('student');
  const [error, setError] = useState<string | null>(null);
  /** Whether the team's starting PIN is set, and the box to set or change it. */
  const [startingSet, setStartingSet] = useState<boolean | null>(null);
  const [starting, setStarting] = useState('');

  const reload = useCallback(async () => {
    try {
      const [p, s, st] = await Promise.all([adminRoster(), adminSessions(), startingPinSet()]);
      setPeople(p);
      setSessions(s);
      setStartingSet(st);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => void reload(), [reload]);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await reload();
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function add() {
    await run(() => addPerson(name, role));
    setName('');
  }

  function toggleArea(p: AdminPerson, a: Area) {
    const areas = p.areas.includes(a) ? p.areas.filter((x) => x !== a) : [...p.areas, a];
    void run(() => updatePerson(p.id, { areas }));
  }

  function resetPin(p: AdminPerson) {
    if (!confirm(`Reset ${p.name} to the starting PIN? Their own PIN stops working and phones signed in as them sign out. Next time they type the starting PIN and choose a new one.`)) return;
    void run(() => resetPersonPin(p.id));
  }

  async function saveStarting() {
    if (startingSet && !confirm('Change the starting PIN? Students who already chose their own PIN are not affected.')) return;
    await run(() => setStartingPin(starting));
    setStarting('');
  }

  function setGithub(p: AdminPerson) {
    const next = prompt(`${p.name}'s GitHub username (blank to clear). The quest page warns when another account pushes to their task.`, p.githubLogin ?? '');
    if (next !== null && next.trim() !== (p.githubLogin ?? '')) void run(() => updatePerson(p.id, { githubLogin: next.trim() }));
  }

  function rename(p: AdminPerson) {
    const next = prompt(`New name for ${p.name}`, p.name)?.trim();
    if (next && next !== p.name) void run(() => updatePerson(p.id, { name: next }));
  }

  return (
    <main>
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <h1>Team roster</h1>
      <p className="note">First names or nicknames only: no surnames or emails. Hiding someone keeps their old notes.</p>

      <form
        className="roster-add"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input placeholder="First name or nickname" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} />
        <select value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Role">
          <option value="student">Student</option>
          <option value="mentor">Mentor</option>
        </select>
        <button type="submit" disabled={!name.trim()}>Add</button>
      </form>
      {error && <p className="error">{error}</p>}
      <h2 className="label">Starting PIN</h2>
      <p className="note">
        Students sign in from a quest page, the Team page or the Notebook (“Sign in with your PIN”): they tap their name and type their PIN, so ShopTalk knows who is at the
        keyboard (for their quests on a shared computer). The first time, everyone types this starting PIN and then must
        choose their own. Tell it to students in person or on paper; don't text or post it. Until a student chooses their
        own PIN, anyone who knows the starting PIN can sign in as them, so have them do it soon.
      </p>
      <form
        className="roster-add"
        onSubmit={(e) => {
          e.preventDefault();
          void saveStarting();
        }}
      >
        <input
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          placeholder={startingSet ? 'New starting PIN (6 digits)' : 'Starting PIN (6 digits)'}
          value={starting}
          onChange={(e) => setStarting(e.target.value)}
          maxLength={6}
        />
        <button type="submit" disabled={!/^\d{6}$/.test(starting)}>{startingSet ? 'Change' : 'Set'}</button>
      </form>
      <p className="note">
        {startingSet === null ? '' : startingSet ? 'The starting PIN is set.' : 'No starting PIN yet: students cannot sign in for the first time until you set one.'}
      </p>
      <p className="note">
        A student's PIN can also open some mentor jobs: tick them, and it opens only those, for 12 hours each time they sign in.
      </p>

      {shownPin && (
        <div className="pin-shown" role="status">
          <p>
            <strong>{shownPin.name}'s mentor PIN: <span className="pin">{shownPin.pin}</span></strong>
          </p>
          <p className="hint small">
            Give it to {shownPin.name} privately; it isn't shown again. They sign in at Home › Sign in with my PIN: tap their name, then
            this PIN. It opens this team's mentor pages for 12 hours each time.
          </p>
          <button className="secondary" onClick={() => setShownPin(null)}>Done</button>
        </div>
      )}
      <ul className="roster">
        {people.map((p) => (
          <li key={p.id} className={p.active ? '' : 'hidden-person'}>
            <span className="who">
              {p.name}
              {p.role === 'mentor' && <small> · mentor</small>}
              {!p.active && <small> · hidden</small>}
            </span>
            <button className="link" onClick={() => rename(p)}>Rename</button>
            <button className="link" onClick={() => void run(() => updatePerson(p.id, { role: p.role === 'mentor' ? 'student' : 'mentor' }))}>
              {p.role === 'mentor' ? 'Make student' : 'Make mentor'}
            </button>
            <button className="link" onClick={() => void run(() => updatePerson(p.id, { active: !p.active }))}>
              {p.active ? 'Hide' : 'Show'}
            </button>
            {p.active && (
              <label className="consent" title="AI drafts of PARTY notes are made only for people whose parent consent is ticked">
                <input type="checkbox" checked={p.aiConsent} onChange={() => void run(() => updatePerson(p.id, { aiConsent: !p.aiConsent }))} /> AI consent
              </label>
            )}
            {p.role === 'mentor' && p.active && (
              <button className="link" onClick={() => void run(async () => setShownPin(await giveMentorPin(p.id)))}>
                {p.hasPin ? 'New mentor PIN' : 'Give mentor PIN'}
              </button>
            )}
            {p.role === 'student' && p.active && (
              <div className="pin-areas">
                {AREAS.map((a) => (
                  <label key={a} title={AREA_HINTS[a]}>
                    <input type="checkbox" checked={p.areas.includes(a)} onChange={() => toggleArea(p, a)} /> {AREA_LABELS[a]}
                  </label>
                ))}
                <small>{p.hasPin ? 'Has their own PIN' : 'Not signed in yet: uses the starting PIN'}</small>
                <button className="link" onClick={() => setGithub(p)}>{p.githubLogin ? `GitHub: ${p.githubLogin}` : 'Add GitHub username'}</button>
                {p.hasPin && (
                  <button className="link" onClick={() => resetPin(p)}>Reset to starting PIN</button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>

      <h2 className="label">Joined phones</h2>
      <p className="note">Sign out a lost phone, or one that someone outside the team used.</p>
      <ul className="roster">
        {sessions.map((s) => (
          <li key={s.id}>
            <span className="who">
              {describeBrowser(s.label)}
              {s.current && <small> · this phone</small>}
              {s.mentorUntil && new Date(s.mentorUntil) > new Date() && <small> · mentor mode</small>}
              {s.accessName && s.accessUntil && new Date(s.accessUntil) > new Date() && <small> · {s.accessName}'s PIN</small>}
              <small className="when"> · last used {new Date(s.lastSeen + (s.lastSeen.endsWith('Z') ? '' : 'Z')).toLocaleString()}</small>
            </span>
            {!s.current && (
              <button className="link" onClick={() => void run(() => endSession(s.id))}>
                Sign out
              </button>
            )}
          </li>
        ))}
      </ul>

      <button className="secondary" onClick={() => void lockMentor().then(onLocked, (e) => setError(errorText(e)))}>
        Lock mentor mode on this phone
      </button>
    </main>
  );
}

/** "iPhone · Safari" from a user-agent string, enough to recognize a phone. */
function describeBrowser(ua: string | null): string {
  if (!ua) return 'Unknown device';
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'Chromebook' : 'Device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${device} · ${browser}`;
}
