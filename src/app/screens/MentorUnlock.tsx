import { useState } from 'react';
import { errorText, unlockMentor } from '../api';
import { navigate } from '../router';

/**
 * Shown on mentor-only pages until the mentor PIN is typed on this phone (lasts 12 hours). With `personal` (at /unlock),
 * it is for a team member's own PIN, which opens only the mentor areas a mentor gave them.
 */
export function MentorUnlock({ onUnlocked, personal = false }: { onUnlocked: () => void; personal?: boolean }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await unlockMentor(pin);
      onUnlocked();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="name-picker">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <h1>{personal ? 'Sign in with your PIN' : 'Mentors only'}</h1>
      {personal ? (
        <p>Type the PIN a mentor gave you, so ShopTalk knows it’s you at this keyboard. It also opens anything a mentor set it up for. It lasts 12 hours, or until you lock it or someone else signs in.</p>
      ) : (
        <p>Type the mentor PIN. This phone stays in mentor mode for 12 hours, or until you lock it.</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input autoFocus type="password" autoComplete="off" autoCorrect="off" autoCapitalize="none" placeholder={personal ? 'PIN' : 'Mentor PIN'} value={pin} onChange={(e) => setPin(e.target.value)} maxLength={40} />
        <button type="submit" disabled={!pin.trim() || busy}>
          {busy ? 'Checking…' : personal ? 'Sign in' : 'Unlock'}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </main>
  );
}
