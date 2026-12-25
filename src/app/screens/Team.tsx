import { useEffect, useState } from 'react';
import { errorText, membersBoard, type Me, type MemberProfile, type PublicConfig } from '../api';
import { MemberCard } from '../components/MemberCard';
import { navigate } from '../router';

/** /team: the current team's profiles (shown by a mentor), with the way in to edit your own (/team/me). */
export function Team({ config, me }: { config: PublicConfig; me: Me }) {
  const [people, setPeople] = useState<MemberProfile[] | null>(null);
  const [mine, setMine] = useState<MemberProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    membersBoard().then((r) => (setPeople(r.people), setMine(r.mine)), (e) => setError(errorText(e)));
  }, []);

  return (
    <main className="alumni">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <p className="kicker">{config.team.name}</p>
      <h1>Our team</h1>
      <p>Who's on the team this season, and what they're into. <button className="link" onClick={() => navigate('/alumni')}>See our alumni</button></p>

      <div className="alumni-way-in">
        <p>
          <strong>{me.person ? `Hi, ${me.person.name}.` : 'On the team?'}</strong>{' '}
          {me.person ? 'Fill in your profile: your role, seasons, interests, plans and a picture.' : 'Type your own PIN to fill in your profile.'}
        </p>
        <button onClick={() => navigate(me.person ? '/team/me' : `/unlock?back=${encodeURIComponent('/team/me')}`)}>
          {me.person ? (mine?.status ? 'Edit my profile' : 'Start my profile') : 'Type my PIN'}
        </button>
      </div>

      {mine && mine.status && mine.status !== 'shown' && (
        <div className="alumni-mine">
          <p className="status-pending">
            {mine.status === 'pending' ? 'Your profile is saved. Only you can see it here until a mentor shows it to the team.' : 'A mentor has hidden your profile for now.'}
          </p>
          <MemberCard p={mine} />
        </div>
      )}
      {mine?.status === 'shown' && mine.photo && !mine.photoOk && <p className="hint">Your new picture shows to the team once a mentor approves it.</p>}

      {error && <p className="error">{error}</p>}
      {people && !people.length && <p className="hint">No profiles are shown yet.</p>}
      {people?.map((p) => (
        <MemberCard key={p.id} p={p} />
      ))}
    </main>
  );
}
