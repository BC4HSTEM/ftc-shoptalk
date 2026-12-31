import { useEffect, useState } from 'react';
import { errorText, fetchRoster, signInPerson, type Person } from '../api';
import { navigate } from '../router';
import { MentorUnlock } from './MentorUnlock';

const PIN_DIGITS = 6;

/**
 * /unlock: a student says who is at the keyboard. Tap your name, then type your PIN. The first time, that is the team's
 * starting PIN (a mentor tells you it), and then you choose your own. Mentors use the mentor PIN instead.
 */
export function PersonSignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [person, setPerson] = useState<Person | null>(null);
  const [step, setStep] = useState<'name' | 'pin' | 'choose' | 'mentor'>('name');
  const [pin, setPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchRoster().then(setPeople, (e) => setError(errorText(e)));
  }, []);

  if (step === 'mentor') return <MentorUnlock onUnlocked={onSignedIn} />;

  function pick(p: Person) {
    setPerson(p);
    setPin('');
    setError(null);
    setStep('pin');
  }

  function backToNames() {
    setPerson(null);
    setPin('');
    setNewPin('');
    setAgain('');
    setError(null);
    setStep('name');
  }

  async function submit() {
    if (!person) return;
    if (step === 'choose' && newPin !== again) return setError("The two PINs don't match. Type your new PIN twice.");
    setBusy(true);
    setError(null);
    try {
      const r = await signInPerson(person.id, pin, step === 'choose' ? newPin : undefined);
      if (r.needNewPin) setStep('choose');
      else onSignedIn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const students = people?.filter((p) => p.role === 'student') ?? [];
  const mentors = people?.filter((p) => p.role === 'mentor') ?? [];
  const digits = { inputMode: 'numeric' as const, pattern: '[0-9]*', autoComplete: 'off', autoCorrect: 'off', maxLength: 12 };

  return (
    <main className="name-picker">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      {step === 'name' && (
        <>
          <h1>Who's at the keyboard?</h1>
          <p>Tap your name, then type your PIN. It lasts 12 hours, or until you sign out or someone else signs in.</p>
          {people === null && !error && <p>Loading names…</p>}
          {people !== null && !students.length && <p>No students on the roster yet. A mentor adds names at Home › Team roster.</p>}
          <div className="chips">
            {students.map((p) => (
              <button key={p.id} className="chip" onClick={() => pick(p)}>
                {p.name}
              </button>
            ))}
          </div>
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
          <p className="hint">
            Program admin? <button className="link" onClick={() => setStep('mentor')}>Use the mentor PIN</button>
          </p>
        </>
      )}
      {step === 'pin' && person && (
        <>
          <h1>Hi {person.name}!</h1>
          <p>Type your PIN. First time? Type the team's starting PIN that a mentor told you; next you'll choose your own.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <input autoFocus type="password" placeholder="PIN" value={pin} onChange={(e) => setPin(e.target.value)} {...digits} />
            <button type="submit" disabled={!pin.trim() || busy}>{busy ? 'Checking…' : 'Sign in'}</button>
          </form>
          <p className="hint">
            Not {person.name}? <button className="link" onClick={backToNames}>Pick your name</button>
          </p>
        </>
      )}
      {step === 'choose' && person && (
        <>
          <h1>Choose your own PIN</h1>
          <p>
            {PIN_DIGITS} digits that only you know. You'll type it every time you sign in. Don't use your birthday or
            123456, and don't share it: anyone with it can sign in as you.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <input autoFocus type="password" placeholder="New PIN" value={newPin} onChange={(e) => setNewPin(e.target.value)} {...digits} />
            <input type="password" placeholder="New PIN again" value={again} onChange={(e) => setAgain(e.target.value)} {...digits} />
            <button type="submit" disabled={newPin.length !== PIN_DIGITS || !again || busy}>{busy ? 'Saving…' : 'Save my PIN and sign in'}</button>
          </form>
          <p className="hint">Forget it later? A mentor can reset you to the starting PIN.</p>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </main>
  );
}
