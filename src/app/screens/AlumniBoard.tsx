import { useEffect, useState } from 'react';
import { alumniBoard, errorText, type AlumniPerson, type PublicConfig } from '../api';
import { AlumniCard } from '../components/AlumniCard';
import { navigate } from '../router';

/**
 * /alumni: where the team's alumni went, with the way in for alumni to add or update their own entry (/alumni/me).
 * The list shows on a joined team phone or for a signed-in alumnus; anyone else sees just the way in.
 */
export function AlumniBoard({ config, teamPhone }: { config: PublicConfig; teamPhone: boolean }) {
  const [people, setPeople] = useState<AlumniPerson[] | null>(null);
  const [meId, setMeId] = useState<number | null>(null);
  const [mine, setMine] = useState<AlumniPerson | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    alumniBoard().then(
      (r) => (setPeople(r.people), setMeId(r.meId), setMine(r.mine ?? null)),
      (e) => (e?.status === 401 ? setLocked(true) : setError(errorText(e))),
    );
  }, []);

  const words = q.trim().toLowerCase();
  const shown = (people ?? []).filter(
    (p) => !words || [p.name, p.teamRoles, ...p.items.flatMap((i) => [i.title, i.place])].some((s) => s?.toLowerCase().includes(words)),
  );

  return (
    <main className="alumni">
      {teamPhone && <button className="link" onClick={() => navigate('/')}>‹ Home</button>}
      <p className="kicker">{config.team.name}</p>
      <h1>Alumni</h1>
      <p>Where our team's alumni went: schools, jobs, hobbies and more.</p>

      <div className="alumni-way-in">
        <p>
          <strong>{meId !== null ? 'Your entry' : 'Were you on the team?'}</strong>{' '}
          {meId !== null ? 'Change your details, items, picture or PIN.' : 'Add yourself with the alumni code from a mentor, or sign in with your PIN to update your entry.'}
        </p>
        <button onClick={() => navigate('/alumni/me')}>{meId !== null ? 'Edit my entry' : 'Add or update my entry'}</button>
      </div>

      {mine && mine.status !== 'shown' && (
        <div className="alumni-mine">
          <p className="status-pending">
            {mine.status === 'pending'
              ? 'Your entry is saved. Only you can see it here until a mentor shows it to the team.'
              : 'A mentor has hidden your entry from the team for now. Only you can see it here.'}
          </p>
          <AlumniCard p={mine} />
        </div>
      )}
      {mine && mine.status === 'shown' && mine.photo && !mine.photoOk && (
        <p className="hint">Your new picture shows to the team once a mentor approves it.</p>
      )}
      {locked && <p className="note">The alumni list is for the team. Sign in as an alumnus with the button above, or join the team on this phone, to see it.</p>}
      {error && <p className="error">{error}</p>}
      {people && people.length > 3 && <input className="alumni-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: a school, a job, a name" />}
      {people && !people.length && <p className="hint">No alumni {mine ? 'are shown to the team' : 'entries'} yet.</p>}
      {shown.map((p) => (
        <AlumniCard key={p.id} p={p} />
      ))}
    </main>
  );
}
