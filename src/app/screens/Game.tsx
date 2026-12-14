import { useEffect, useState } from 'react';
import { api, errorText, gameSeenAt, markGameSeen, type GameWatch, type Me, type PublicConfig } from '../api';
import { describeChange } from '../../shared/gamewatch';
import { navigate } from '../router';

const ago = (iso: string) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 48 * 60 ? `${Math.round(min / 60)} h ago` : new Date(iso).toLocaleDateString();
};
const date = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');

/** Game Watch: what changed in the manual and team updates, and every document with its version. */
export function Game({ config, me }: { config: PublicConfig; me: Me }) {
  const [game, setGame] = useState<GameWatch | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [seenBefore] = useState(gameSeenAt);

  const load = () => api<GameWatch>('/api/game').then(setGame, (e) => setError(errorText(e)));
  useEffect(() => {
    void load().then(markGameSeen);
  }, []);
  const checkNow = async () => {
    setChecking(true);
    try {
      const r = await api<{ ok: boolean; error?: string; changes: unknown[]; baseline?: boolean }>('/api/admin/game/check', { body: {} });
      setError(r.ok ? null : (r.error ?? 'Check failed'));
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setChecking(false);
    }
  };

  const groups = game ? [...new Set(game.documents.map((d) => d.group))] : [];
  return (
    <main className="game">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <p className="kicker">{config.team.name}</p>
      <h1>Game manual</h1>
      <nav className="links">
        <button className="link" onClick={() => navigate('/game/reference')}>Quick reference: scoring, start, sizes</button>
        <a href="https://ftc-cmchatbot.firstinspires.org/" target="_blank" rel="noreferrer">Ask FIRST’s manual chatbot</a>
      </nav>
      {error && <p className="error">{error}</p>}
      {!game && !error && <p>Loading…</p>}
      {game && (
        <>
          <p className="hint">
            {game.state
              ? `${game.state.ok ? 'Checked' : 'Last check failed'} ${ago(game.state.checkedAt)}${game.state.error ? `: ${game.state.error}` : ''}. Checked every hour.`
              : 'Not checked yet. The first hourly check saves a starting point.'}{' '}
            {game.watching && (
              <a href={game.watching} target="_blank" rel="noreferrer">Official game page</a>
            )}
          </p>
          {me.role === 'mentor' && (
            <button className="secondary" disabled={checking} onClick={checkNow}>
              {checking ? 'Checking…' : 'Check now'}
            </button>
          )}

          <h2>What changed</h2>
          {game.changes.length === 0 && <p className="hint">No changes since Game Watch started.</p>}
          <ul className="game-changes">
            {game.changes.map((c) => (
              <li key={c.id} className={c.foundAt > seenBefore ? 'fresh' : ''}>
                <a href={c.url} target="_blank" rel="noreferrer">{describeChange(c)}</a>
                <small>found {ago(c.foundAt)}</small>
              </li>
            ))}
          </ul>

          {groups.map((g) => (
            <details key={g} className="game-docs" open={g === 'Manual Sections'}>
              <summary>
                <h2>{g}</h2>
                <span className="hint">{game.documents.filter((d) => d.group === g).length}</span>
              </summary>
              <ul>
                {game.documents
                  .filter((d) => d.group === g)
                  .sort((a, b) => (g === 'Team Updates' ? b.path.localeCompare(a.path) : a.path.localeCompare(b.path, undefined, { numeric: true })))
                  .map((d) => (
                    <li key={d.path}>
                      <a href={d.url} target="_blank" rel="noreferrer">{d.title}</a>
                      <small>
                        {d.version}
                        {d.updated ? ` · ${date(d.updated)}` : ''}
                      </small>
                    </li>
                  ))}
              </ul>
            </details>
          ))}
        </>
      )}
    </main>
  );
}
