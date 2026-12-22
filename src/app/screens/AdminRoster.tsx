import { useCallback, useEffect, useState } from 'react';
import {
  addPerson,
  adminRoster,
  adminSessions,
  endSession,
  errorText,
  lockMentor,
  newPersonPin,
  removePersonPin,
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
  const [sessions, setSessions] = useState<PhoneSession[]>([]);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('student');
  const [error, setError] = useState<string | null>(null);
  /** A PIN just drawn, shown once: { name, pin }. */
  const [shown, setShown] = useState<{ name: string; pin: string } | null>(null);

  const reload = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([adminRoster(), adminSessions()]);
      setPeople(p);
      setSessions(s);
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

  function givePin(p: AdminPerson) {
    if (p.hasPin && !confirm(`Give ${p.name} a new PIN? Their old PIN stops working, and phones unlocked with it lock.`)) return;
    void run(async () => setShown({ name: p.name, pin: await newPersonPin(p.id) }));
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
      <p className="note">
        Give each student a PIN so ShopTalk knows who is at the keyboard, for their quests on a shared computer. A PIN can
        also open some mentor jobs: tick them, and it opens only those, for 12 hours each time they type it. The roster,
        phones and PINs stay with mentors.
      </p>
      {shown && (
        <div className="pin-shown" role="status">
          <p>
            <strong>{shown.name}'s PIN: <span className="pin">{shown.pin}</span></strong>
          </p>
          <p className="hint small">Write it on paper and hand it to {shown.name}. It isn't shown again; don't text or post it.</p>
          <button className="secondary" onClick={() => setShown(null)}>Done</button>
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
            {p.role === 'student' && p.active && (
              <div className="pin-areas">
                {AREAS.map((a) => (
                  <label key={a} title={AREA_HINTS[a]}>
                    <input type="checkbox" checked={p.areas.includes(a)} onChange={() => toggleArea(p, a)} /> {AREA_LABELS[a]}
                  </label>
                ))}
                <button className="link" onClick={() => givePin(p)}>{p.hasPin ? 'New PIN' : 'Give a PIN'}</button>
                {p.hasPin && (
                  <button className="link" onClick={() => void run(() => removePersonPin(p.id))}>Remove PIN</button>
                )}
                {p.hasPin && !p.areas.length && <small>PIN signs them in; it opens no mentor jobs</small>}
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
