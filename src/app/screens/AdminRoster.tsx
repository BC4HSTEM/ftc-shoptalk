import { useCallback, useEffect, useState } from 'react';
import {
  addPerson,
  adminRoster,
  adminSessions,
  endSession,
  errorText,
  lockMentor,
  updatePerson,
  type AdminPerson,
  type PhoneSession,
} from '../api';
import type { Role } from '../../shared/roster';
import { navigate } from '../router';

/** Mentors: who can be picked on the capture screen, and which phones have joined. */
export function AdminRoster({ onLocked }: { onLocked: () => void }) {
  const [people, setPeople] = useState<AdminPerson[]>([]);
  const [sessions, setSessions] = useState<PhoneSession[]>([]);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('student');
  const [error, setError] = useState<string | null>(null);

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
