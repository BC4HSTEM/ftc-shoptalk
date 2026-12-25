import { useState } from 'react';
import { errorText, joinTeam, type PublicConfig } from '../api';
import { navigate } from '../router';

/** First screen on a new phone: type the team's join code once. */
export function Join({ config, onJoined }: { config: PublicConfig; onJoined: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await joinTeam(code);
      onJoined();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="name-picker">
      <p className="kicker">{config.team.name}</p>
      <h1>Join the team</h1>
      <p>Type the team code. You only do this once on each phone.</p>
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
      <p className="note">Don't have the code? Ask a mentor. Please don't post it in public places.</p>
      <p className="note">
        Were you on the team before? <button className="link" onClick={() => navigate('/alumni/me')}>Alumni, come in here</button>
      </p>
    </main>
  );
}
