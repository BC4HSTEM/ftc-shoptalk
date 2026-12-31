import { useEffect, useState } from 'react';
import { errorText, fetchTeams, joinTeam, type PublicConfig, type TeamSummary } from '../api';
import { navigate } from '../router';
import { TeamBadge } from '../components/TeamBadge';

/**
 * First screen on a new phone, iPad or laptop: pick your team (when the program has more than one), then type the
 * program's code once.
 */
export function Join({ config, onJoined }: { config: PublicConfig; onJoined: () => void }) {
  const [teams, setTeams] = useState<TeamSummary[] | null>(null);
  const [team, setTeam] = useState<TeamSummary | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchTeams().then(
      (list) => {
        setTeams(list);
        if (list.length === 1) setTeam(list[0]);
      },
      // Offline or an older server: join without picking, as before teams.
      () => setTeams([]),
    );
  }, []);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await joinTeam(code, team?.id);
      onJoined();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!teams) return <main className="center">Loading…</main>;

  const several = teams.length > 1;
  if (several && !team) {
    return (
      <main className="name-picker">
        <p className="kicker">ShopTalk</p>
        <h1>Which team?</h1>
        <p>Pick the team this {deviceWord()} is for. You only do this once.</p>
        <div className="team-picker">
          {teams.map((t) => (
            <button key={t.id} onClick={() => setTeam(t)} style={t.colors ? { borderColor: t.colors.primary } : undefined}>
              <TeamBadge team={t} />
            </button>
          ))}
        </div>
        <p className="note">
          Were you on a team before? <button className="link" onClick={() => navigate('/alumni/me')}>Alumni, come in here</button>
        </p>
      </main>
    );
  }

  return (
    <main className="name-picker">
      {team ? <TeamBadge team={team} /> : <p className="kicker">{config.team.name}</p>}
      <h1>Join the team</h1>
      <p>Type the team code. You only do this once on each {deviceWord()}.</p>
      {!config.joinCodeSet && <p className="error">A mentor still needs to set the join code on the server.</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input
          autoFocus
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          placeholder="Team code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          maxLength={100}
        />
        <button type="submit" disabled={!code.trim() || busy}>
          {busy ? 'Joining…' : 'Join'}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {several && (
        <p>
          <button className="link" onClick={() => setTeam(null)}>‹ Pick another team</button>
        </p>
      )}
      <p className="note">Don't have the code? Ask a mentor. Please don't post it in public places.</p>
      <p className="note">
        Were you on the team before? <button className="link" onClick={() => navigate('/alumni/me')}>Alumni, come in here</button>
      </p>
    </main>
  );
}

const deviceWord = () => (/iPad|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document ? 'iPad' : /Mobi|Android|iPhone/.test(navigator.userAgent) ? 'phone' : 'device');
