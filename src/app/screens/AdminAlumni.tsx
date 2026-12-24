import { useCallback, useEffect, useState } from 'react';
import { adminAlumni, adminAlumniPhotoOk, adminAlumniPin, adminRemoveAlumniPhoto, adminRemoveAlumni, adminRemoveAlumniItem, adminSetAlumniStatus, errorText, type AlumniPerson } from '../api';
import { AlumniCard } from '../components/AlumniCard';
import { navigate } from '../router';

/** Mentors: let new alumni entries through, hide or remove them, and give a new PIN to someone who forgot theirs. */
export function AdminAlumni() {
  const [people, setPeople] = useState<AlumniPerson[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<{ name: string; pin: string } | null>(null);

  const reload = useCallback(() => adminAlumni().then(setPeople, (e) => setError(errorText(e))), []);
  useEffect(() => void reload(), [reload]);
  const run = (action: () => Promise<unknown>) => {
    setError(null);
    action().then(reload, (e) => setError(errorText(e)));
  };

  return (
    <main className="alumni">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <h1>Alumni entries</h1>
      <p className="note">
        Alumni add themselves at <strong>/alumni</strong> with the alumni code, then sign in later with their name and the PIN
        they chose. New entries wait here until you show them to the team.
      </p>
      {error && <p className="error">{error}</p>}
      {shown && (
        <div className="pin-shown" role="status">
          <p>
            <strong>{shown.name}'s new PIN: <span className="pin">{shown.pin}</span></strong>
          </p>
          <p className="hint small">Give it to {shown.name} privately. It isn't shown again; they can change it after signing in.</p>
          <button className="secondary" onClick={() => setShown(null)}>Done</button>
        </div>
      )}
      {!people.length && <p className="hint">No alumni entries yet.</p>}
      {people.map((p) => (
        <AlumniCard key={p.id} p={p}>
          <p className="alumni-admin">
            <span className={`status-${p.status}`}>{p.status === 'pending' ? 'New: not shown yet' : p.status === 'shown' ? 'Shown to the team' : 'Hidden'}</span>
            {p.status !== 'shown' && <button className="link" onClick={() => run(() => adminSetAlumniStatus(p.id, 'shown'))}>Show to the team</button>}
            {p.status !== 'hidden' && <button className="link" onClick={() => run(() => adminSetAlumniStatus(p.id, 'hidden'))}>Hide</button>}
            <button
              className="link"
              onClick={() =>
                confirm(`Give ${p.name} a new PIN? Their old PIN stops working.`) &&
                run(async () => setShown({ name: p.name, pin: await adminAlumniPin(p.id) }))
              }
            >
              New PIN
            </button>
            <button className="link" onClick={() => confirm(`Remove ${p.name}'s whole entry? This can't be undone.`) && run(() => adminRemoveAlumni(p.id))}>
              Remove entry
            </button>
          </p>
          {p.photo && (
            <p className="alumni-admin">
              {p.photoOk ? <span>Picture approved</span> : <span className="status-pending">Picture waiting for you</span>}
              {p.photoOk ? (
                <button className="link" onClick={() => run(() => adminAlumniPhotoOk(p.id, false))}>Hide picture</button>
              ) : (
                <button className="link" onClick={() => run(() => adminAlumniPhotoOk(p.id, true))}>Approve picture</button>
              )}
              <button className="link" onClick={() => confirm(`Delete ${p.name}'s picture?`) && run(() => adminRemoveAlumniPhoto(p.id))}>Delete picture</button>
            </p>
          )}
          {p.items.length > 0 && (
            <details>
              <summary className="hint">Remove one item</summary>
              <ul>
                {p.items.map((i) => (
                  <li key={i.id}>
                    {i.title}
                    {i.place ? ` · ${i.place}` : ''}{' '}
                    <button className="link" onClick={() => confirm(`Remove “${i.title}”?`) && run(() => adminRemoveAlumniItem(i.id))}>Remove</button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </AlumniCard>
      ))}
    </main>
  );
}
