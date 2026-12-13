import { useEffect, useState } from 'react';
import { errorText, fetchRoster, setAuthor, type Person } from '../api';
import { navigate } from '../router';

/**
 * "Who's talking?" Names come from the team roster, which mentors manage at /admin/roster.
 * On a shared station phone, switching person is one tap.
 */
export function NamePicker({ onPicked }: { onPicked: (p: Person) => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchRoster().then(setPeople, (e) => setError(errorText(e)));
  }, []);

  function pick(p: Person) {
    setAuthor(p);
    onPicked(p);
  }

  const students = people?.filter((p) => p.role === 'student') ?? [];
  const mentors = people?.filter((p) => p.role === 'mentor') ?? [];

  return (
    <main className="name-picker">
      <button className="link" onClick={() => navigate('/')}>‹ Robots</button>
      <h1>Who's talking?</h1>
      {error && <p className="error">{error}</p>}
      {people === null && !error && <p>Loading names…</p>}
      {people?.length === 0 && <p>The roster is empty. A mentor adds names at Home → Team roster.</p>}
      {students.length > 0 && (
        <div className="chips">
          {students.map((p) => (
            <button key={p.id} className="chip" onClick={() => pick(p)}>
              {p.name}
            </button>
          ))}
        </div>
      )}
      {mentors.length > 0 && (
        <>
          <h2 className="label">Mentors</h2>
          <div className="chips">
            {mentors.map((p) => (
              <button key={p.id} className="chip" onClick={() => pick(p)}>
                {p.name}
              </button>
            ))}
          </div>
        </>
      )}
      <p className="note">Not on the list? Ask a mentor to add you.</p>
    </main>
  );
}
