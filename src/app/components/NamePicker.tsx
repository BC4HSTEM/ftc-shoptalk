import { useState } from 'react';
import { setAuthor } from '../api';

const NAMES_KEY = 'shoptalk.names';

/**
 * "Who are you?" until real sign-in arrives (milestone 3).
 * Shared station phones remember everyone who has used them, so switching is one tap.
 */
export function NamePicker({ onPicked }: { onPicked: (name: string) => void }) {
  const [names] = useState<string[]>(() => JSON.parse(localStorage.getItem(NAMES_KEY) ?? '[]'));
  const [name, setName] = useState('');

  function pick(n: string) {
    const clean = n.trim();
    if (!clean) return;
    setAuthor(clean);
    localStorage.setItem(NAMES_KEY, JSON.stringify([clean, ...names.filter((x) => x !== clean)].slice(0, 30)));
    onPicked(clean);
  }

  return (
    <main className="name-picker">
      <h1>Who's talking?</h1>
      {names.length > 0 && (
        <div className="chips">
          {names.map((n) => (
            <button key={n} className="chip" onClick={() => pick(n)}>
              {n}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          pick(name);
        }}
      >
        <input autoFocus placeholder="Your first name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        <button type="submit" disabled={!name.trim()}>
          That's me
        </button>
      </form>
      <p className="note">First names only. Real sign-in is coming.</p>
    </main>
  );
}
