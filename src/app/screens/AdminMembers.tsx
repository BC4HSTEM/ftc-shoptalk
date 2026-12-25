import { useCallback, useEffect, useState } from 'react';
import {
  adminMemberPhotoOk,
  adminMembers,
  adminMoveToAlumni,
  adminRemoveMemberPhoto,
  adminSetMemberStatus,
  errorText,
  type LeaveReason,
  type MemberProfile,
} from '../api';
import { LEAVE_LABELS, LEAVE_REASONS } from '../../shared/members';
import { MemberCard } from '../components/MemberCard';
import { navigate } from '../router';

/** Mentors: show team profiles and pictures, and move someone who left the team to alumni. */
export function AdminMembers() {
  const [people, setPeople] = useState<MemberProfile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState<MemberProfile | null>(null);
  const [moved, setMoved] = useState<{ name: string; pin: string } | null>(null);

  const reload = useCallback(() => adminMembers().then(setPeople, (e) => setError(errorText(e))), []);
  useEffect(() => void reload(), [reload]);
  const run = (action: () => Promise<unknown>) => {
    setError(null);
    action().then(reload, (e) => setError(errorText(e)));
  };

  const started = people.filter((p) => p.status);
  const notYet = people.filter((p) => !p.status);

  return (
    <main className="alumni">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <h1>Team profiles</h1>
      <p className="note">
        Team members fill in their profile at <strong>Our team → Edit my profile</strong> with their own PIN. New profiles and
        pictures wait here until you show them. When someone leaves the team, move them to alumni.
      </p>
      {error && <p className="error">{error}</p>}
      {moved && (
        <div className="pin-shown" role="status">
          <p>
            <strong>{moved.name} is now on the alumni page (waiting for you under Alumni entries). Their alumni PIN: <span className="pin">{moved.pin}</span></strong>
          </p>
          <p className="hint small">
            Give it to {moved.name} privately. It isn't shown again. They sign in at /alumni → Add or update my entry with their name
            and this PIN, and can change it there.
          </p>
          <button className="secondary" onClick={() => setMoved(null)}>Done</button>
        </div>
      )}
      {moving && (
        <MoveForm
          p={moving}
          onCancel={() => setMoving(null)}
          onMove={(reason, gradYear) =>
            run(async () => {
              const r = await adminMoveToAlumni(moving.id, reason, gradYear);
              setMoving(null);
              setMoved({ name: r.name, pin: r.pin });
            })
          }
        />
      )}

      {started.map((p) => (
        <MemberCard key={p.id} p={p}>
          <p className="alumni-admin">
            <span className={`status-${p.status}`}>{p.status === 'pending' ? 'New: not shown yet' : p.status === 'shown' ? 'Shown to the team' : 'Hidden'}</span>
            {p.status !== 'shown' && <button className="link" onClick={() => run(() => adminSetMemberStatus(p.id, 'shown'))}>Show to the team</button>}
            {p.status !== 'hidden' && <button className="link" onClick={() => run(() => adminSetMemberStatus(p.id, 'hidden'))}>Hide</button>}
            {p.role === 'student' && <button className="link" onClick={() => setMoving(p)}>Move to alumni…</button>}
          </p>
          {p.photo && (
            <p className="alumni-admin">
              {p.photoOk ? <span>Picture approved</span> : <span className="status-pending">Picture waiting for you</span>}
              {p.photoOk ? (
                <button className="link" onClick={() => run(() => adminMemberPhotoOk(p.id, false))}>Hide picture</button>
              ) : (
                <button className="link" onClick={() => run(() => adminMemberPhotoOk(p.id, true))}>Approve picture</button>
              )}
              <button className="link" onClick={() => confirm(`Delete ${p.name}'s picture?`) && run(() => adminRemoveMemberPhoto(p.id))}>Delete picture</button>
            </p>
          )}
        </MemberCard>
      ))}

      {notYet.length > 0 && (
        <>
          <h2 className="label">No profile yet</h2>
          <ul className="roster">
            {notYet.map((p) => (
              <li key={p.id}>
                <span className="who">{p.name}{p.role === 'mentor' && <small> · mentor</small>}</span>
                {p.role === 'student' && <button className="link" onClick={() => setMoving(p)}>Move to alumni…</button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}

function MoveForm({ p, onMove, onCancel }: { p: MemberProfile; onMove: (r: LeaveReason, gradYear: number | null) => void; onCancel: () => void }) {
  const [reason, setReason] = useState<LeaveReason>('graduated');
  const [grad, setGrad] = useState('');
  return (
    <form
      className="alumni-item-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (confirm(`Move ${p.name} to alumni? They come off the active roster and their PIN stops working.`)) onMove(reason, grad ? Number(grad) : null);
      }}
    >
      <h2 className="label">Move {p.name} to alumni</h2>
      <p className="hint small">
        Their profile, interests and picture become an alumni entry that waits for you under Alumni entries. They come off the
        active roster, and their personal PIN stops working. Their old notes and quests keep their name.
      </p>
      <div className="chips">
        {LEAVE_REASONS.map((r) => (
          <button type="button" key={r} className={`chip${reason === r ? ' on' : ''}`} onClick={() => setReason(r)}>{LEAVE_LABELS[r]}</button>
        ))}
      </div>
      <input inputMode="numeric" value={grad} onChange={(e) => setGrad(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="Year they finish high school (optional)" />
      <button type="submit">Move to alumni</button> <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
    </form>
  );
}
