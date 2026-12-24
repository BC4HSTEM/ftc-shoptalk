import { useEffect, useState } from 'react';
import { alumniBoard, errorText, type AlumniPerson } from '../api';
import { AlumniCard } from '../components/AlumniCard';
import { navigate } from '../router';

/** /alumni/board: where the team's alumni went. For a joined team phone, or a signed-in alumnus. */
export function AlumniBoard({ teamPhone }: { teamPhone: boolean }) {
  const [people, setPeople] = useState<AlumniPerson[] | null>(null);
  const [meId, setMeId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    alumniBoard().then((r) => (setPeople(r.people), setMeId(r.meId)), (e) => setError(errorText(e)));
  }, []);

  const words = q.trim().toLowerCase();
  const shown = (people ?? []).filter(
    (p) => !words || [p.name, p.teamRoles, ...p.items.flatMap((i) => [i.title, i.place])].some((s) => s?.toLowerCase().includes(words)),
  );

  return (
    <main className="alumni">
      <button className="link" onClick={() => navigate(teamPhone && meId === null ? '/' : '/alumni')}>‹ {teamPhone && meId === null ? 'Home' : 'My entry'}</button>
      <h1>Alumni</h1>
      <p className="note">
        Where our team's alumni went: schools, jobs, hobbies and more. Were you on the team?{' '}
        <button className="link" onClick={() => navigate('/alumni')}>Add yourself or update your entry</button>
      </p>
      {error && <p className="error">{error}</p>}
      {people && people.length > 3 && <input className="alumni-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: a school, a job, a name" />}
      {people && !people.length && <p className="hint">No alumni entries yet.</p>}
      {shown.map((p) => (
        <AlumniCard key={p.id} p={p} />
      ))}
    </main>
  );
}
