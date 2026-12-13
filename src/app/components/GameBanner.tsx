import { useEffect, useState } from 'react';
import { api, gameSeenAt, type GameWatch } from '../api';
import { describeChange } from '../../shared/gamewatch';
import { navigate } from '../router';

/** "📣 The game manual changed" on Home, until this phone opens the Game screen. Quiet when offline. */
export function GameBanner() {
  const [changes, setChanges] = useState<GameWatch['changes']>([]);
  useEffect(() => {
    api<GameWatch>(`/api/game?since=${encodeURIComponent(gameSeenAt())}`).then((g) => setChanges(g.changes), () => {});
  }, []);
  if (!changes.length) return null;
  return (
    <button className="game-banner" onClick={() => navigate('/game')}>
      <strong>📣 Game manual or team updates changed</strong>
      {changes.slice(0, 3).map((c) => (
        <span key={c.id}>{describeChange(c)}</span>
      ))}
      {changes.length > 3 && <span>…and {changes.length - 3} more</span>}
      <small>Tap to see what changed</small>
    </button>
  );
}
