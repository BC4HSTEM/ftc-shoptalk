import { useEffect, useState } from 'react';
import {
  alumniAddItem,
  alumniChangePin,
  alumniEditItem,
  alumniMe,
  alumniRemoveItem,
  alumniRemovePhoto,
  alumniUploadPhoto,
  alumniSaveProfile,
  alumniSignIn,
  alumniSignOut,
  alumniStart,
  errorText,
  type AlumniItem,
  type AlumniPerson,
  type PublicConfig,
} from '../api';
import { FTC_SEASONS, ITEM_KINDS, KIND_INFO, PIN_MAX, PIN_MIN, seasonLabel, yearsText, type ItemKind } from '../../shared/alumni';
import { navigate } from '../router';
import { downscalePhoto } from '../media';

const pinOk = (s: string) => new RegExp(`^\\d{${PIN_MIN},${PIN_MAX}}$`).test(s.trim());
const toYear = (s: string) => (s.trim() ? Number(s) : null);

/**
 * /alumni/me: former team members add themselves with the alumni code, choose their own PIN, and keep their entry up to
 * date. Opens without joining the team.
 */
export function Alumni({ config }: { config: PublicConfig }) {
  const [state, setState] = useState<{ codeSet: boolean; person: AlumniPerson | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    alumniMe().then(setState, (e) => setError(errorText(e)));
  }, []);

  if (!state) return <main className="center">{error ?? 'Loading…'}</main>;
  const setPerson = (person: AlumniPerson | null) => setState({ ...state, person });
  return (
    <main className="alumni">
      <button className="link" onClick={() => navigate('/alumni')}>‹ All alumni</button>
      <p className="kicker">{config.team.name}</p>
      {state.person ? <Editor person={state.person} onChange={setPerson} /> : <Welcome codeSet={state.codeSet} onIn={setPerson} />}
    </main>
  );
}

function Welcome({ codeSet, onIn }: { codeSet: boolean; onIn: (p: AlumniPerson) => void }) {
  const [mode, setMode] = useState<'new' | 'back'>('new');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [grad, setGrad] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const r = mode === 'new' ? await alumniStart({ code, name, gradYear: toYear(grad), pin }) : await alumniSignIn(name, pin);
      onIn(r.person);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const ready = mode === 'new' ? code.trim() && name.trim().length >= 2 && pinOk(pin) && pin === pin2 : name.trim() && pin.trim();

  return (
    <>
      <h1>Your alumni entry</h1>
      <p>Were you on the team? Tell today's students where robotics took you: schools, jobs, hobbies and more.</p>
      <div className="chips">
        <button type="button" className={`chip${mode === 'new' ? ' on' : ''}`} onClick={() => setMode('new')}>First time here</button>
        <button type="button" className={`chip${mode === 'back' ? ' on' : ''}`} onClick={() => setMode('back')}>I've been here before</button>
      </div>
      {mode === 'new' && !codeSet && <p className="error">A mentor still needs to set the alumni code.</p>}
      <form
        className="alumni-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {mode === 'new' && (
          <label>
            Alumni code <span className="hint">(from a mentor)</span>
            <input autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} maxLength={100} />
          </label>
        )}
        <label>
          Your name <span className="hint">{mode === 'new' ? '(as the team knew you; add a last initial if it’s common)' : '(as you listed it)'}</span>
          <input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </label>
        {mode === 'new' && (
          <label>
            Year you finished high school <span className="hint">(optional)</span>
            <input inputMode="numeric" value={grad} onChange={(e) => setGrad(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="e.g. 2022" />
          </label>
        )}
        <label>
          {mode === 'new' ? `Choose a PIN (${PIN_MIN} to ${PIN_MAX} digits)` : 'Your PIN'}
          <input type="password" inputMode="numeric" autoComplete={mode === 'new' ? 'new-password' : 'current-password'} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} maxLength={PIN_MAX} />
        </label>
        {mode === 'new' && (
          <label>
            The same PIN again
            <input type="password" inputMode="numeric" autoComplete="new-password" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} maxLength={PIN_MAX} />
          </label>
        )}
        {mode === 'new' && pin2 && pin !== pin2 && <p className="error">The two PINs don't match.</p>}
        <button type="submit" disabled={!ready || busy}>{busy ? 'One moment…' : mode === 'new' ? 'Add me' : 'Sign in'}</button>
      </form>
      {error && <p className="error">{error}</p>}
      <p className="note">
        {mode === 'new'
          ? 'Your PIN lets you come back and update your entry. Mentors see new entries before the team does.'
          : 'Forgot your PIN? A mentor can give you a new one, and you can change it after signing in.'}
      </p>
    </>
  );
}

function Editor({ person, onChange }: { person: AlumniPerson; onChange: (p: AlumniPerson | null) => void }) {
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<{ person: AlumniPerson }>) => {
    setError(null);
    try {
      onChange((await action()).person);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };

  return (
    <>
      <h1>Hi, {person.name}</h1>
      {person.status === 'pending' && <p className="note">Thanks! A mentor will look at your entry before the team sees it. You can keep adding to it.</p>}
      {person.status === 'hidden' && <p className="note">A mentor has hidden your entry from the team for now. Ask them if you're not sure why.</p>}
      {error && <p className="error">{error}</p>}

      <PhotoForm person={person} run={run} />

      <ProfileForm person={person} save={(patch) => run(() => alumniSaveProfile(patch))} />

      {ITEM_KINDS.map((kind) => (
        <KindSection
          key={kind}
          kind={kind}
          items={person.items.filter((i) => i.kind === kind)}
          add={(item) => run(() => alumniAddItem({ ...item, kind }))}
          edit={(id, patch) => run(() => alumniEditItem(id, patch))}
          remove={(id) => run(() => alumniRemoveItem(id))}
        />
      ))}

      <PinForm />

      <p className="note">
        <button className="link" onClick={() => navigate('/alumni')}>See all the alumni</button>
        {' · '}
        <button className="link" onClick={() => void alumniSignOut().then(() => onChange(null), (e) => setError(errorText(e)))}>
          Sign out
        </button>
      </p>
    </>
  );
}

/** Their picture: pick one (it's shrunk on the phone first), change it, or take it off. */
function PhotoForm({ person, run }: { person: AlumniPerson; run: (a: () => Promise<{ person: AlumniPerson }>) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    await run(async () => alumniUploadPhoto(await downscalePhoto(file, 800, 0.85)));
    setBusy(false);
  }
  return (
    <section className="alumni-photo-form">
      <h2 className="label">Your picture</h2>
      {person.photo ? <img className="alumni-photo" src={person.photo} alt="Your picture" /> : <p className="hint">No picture yet.</p>}
      {person.photo && !person.photoOk && <p className="hint small">A mentor will look at this picture before the team sees it.</p>}
      <label className="secondary file-button">
        {busy ? 'Uploading…' : person.photo ? 'Change picture' : 'Add a picture'}
        <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => void pick(e.target.files?.[0]).then(() => (e.target.value = ''))} />
      </label>
      {person.photo && (
        <button className="link" onClick={() => confirm('Take your picture off?') && void run(alumniRemovePhoto)}>
          Remove picture
        </button>
      )}
    </section>
  );
}

function ProfileForm({ person, save }: { person: AlumniPerson; save: (p: Partial<AlumniPerson>) => Promise<boolean> }) {
  const [name, setName] = useState(person.name);
  const [grad, setGrad] = useState(person.gradYear ? String(person.gradYear) : '');
  const [seasons, setSeasons] = useState<string[]>(person.seasons ?? []);
  const [fllYears, setFllYears] = useState(person.fllYears ?? '');
  const [teamRoles, setTeamRoles] = useState(person.teamRoles ?? '');
  const [message, setMessage] = useState(person.message ?? '');
  const [saved, setSaved] = useState(false);
  const [older, setOlder] = useState(false);
  const sameSeasons = seasons.length === (person.seasons ?? []).length && seasons.every((s) => person.seasons.includes(s));
  const dirty =
    name !== person.name ||
    toYear(grad) !== person.gradYear ||
    !sameSeasons ||
    fllYears !== (person.fllYears ?? '') ||
    teamRoles !== (person.teamRoles ?? '') ||
    message !== (person.message ?? '');
  const changed = <T,>(set: (v: T) => void) => (v: T) => (set(v), setSaved(false));
  const toggle = (id: string) => changed(setSeasons)(seasons.includes(id) ? seasons.filter((s) => s !== id) : [...seasons, id]);
  // The ten newest seasons show; older ones open on request (or already show when one of them is ticked).
  const recent = FTC_SEASONS.slice(0, 10);
  const showOlder = older || FTC_SEASONS.slice(10).some((s) => seasons.includes(s.id));

  return (
    <form
      className="alumni-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save({ name, gradYear: toYear(grad), seasons, fllYears, teamRoles, message }).then((ok) => setSaved(ok));
      }}
    >
      <h2 className="label">About you</h2>
      <p className="hint small">Only your name is needed. Fill in whatever you like.</p>
      <label>
        Name
        <input value={name} onChange={(e) => changed(setName)(e.target.value)} maxLength={60} />
      </label>
      <label>
        Year you finished high school
        <input inputMode="numeric" value={grad} onChange={(e) => changed(setGrad)(e.target.value.replace(/\D/g, '').slice(0, 4))} />
      </label>
      <fieldset className="alumni-seasons">
        <legend>FTC seasons you were on the team</legend>
        {(showOlder ? FTC_SEASONS : recent).map((s) => (
          <label key={s.id}>
            <input type="checkbox" checked={seasons.includes(s.id)} onChange={() => toggle(s.id)} /> {seasonLabel(s.id)}
          </label>
        ))}
        {!showOlder && (
          <button type="button" className="link" onClick={() => setOlder(true)}>Earlier seasons</button>
        )}
      </fieldset>
      <label>
        Years in FIRST LEGO League <span className="hint">(if you did FLL)</span>
        <input value={fllYears} onChange={(e) => changed(setFllYears)(e.target.value)} maxLength={40} placeholder="e.g. 2014-2017" />
      </label>
      <label>
        What you did on the team
        <input value={teamRoles} onChange={(e) => changed(setTeamRoles)(e.target.value)} maxLength={200} placeholder="e.g. Driver, CAD, outreach" />
      </label>
      <label>
        A note to future teams
        <textarea rows={3} value={message} onChange={(e) => changed(setMessage)(e.target.value)} maxLength={1000} placeholder="A quote, advice, a favourite memory, what you wish you'd known" />
      </label>
      <button type="submit" disabled={!dirty}>Save</button>
      {saved && !dirty && <span className="hint"> Saved.</span>}
    </form>
  );
}

type ItemFields = Omit<AlumniItem, 'id' | 'kind'>;
const EMPTY: ItemFields = { title: '', place: null, startYear: null, endYear: null, detail: null, url: null };

function KindSection({
  kind,
  items,
  add,
  edit,
  remove,
}: {
  kind: ItemKind;
  items: AlumniItem[];
  add: (i: ItemFields) => Promise<boolean>;
  edit: (id: number, i: ItemFields) => Promise<boolean>;
  remove: (id: number) => Promise<boolean>;
}) {
  const info = KIND_INFO[kind];
  /** null: no form open; 'new': adding; a number: editing that item. */
  const [open, setOpen] = useState<null | 'new' | number>(null);
  return (
    <section className="alumni-kind">
      <h2 className="label">{info.heading}</h2>
      <ul>
        {items.map((i) =>
          open === i.id ? (
            <li key={i.id}>
              <ItemForm kind={kind} start={i} onCancel={() => setOpen(null)} onSave={(f) => edit(i.id, f).then((ok) => ok && setOpen(null))} />
            </li>
          ) : (
            <li key={i.id}>
              <strong>{i.title}</strong>
              {i.place && <> · {i.place}</>}
              {yearsText(i) && <small> · {yearsText(i)}</small>}
              <button className="link" onClick={() => setOpen(i.id)}>Edit</button>
              <button className="link" onClick={() => confirm(`Remove “${i.title}”?`) && void remove(i.id)}>Remove</button>
            </li>
          ),
        )}
      </ul>
      {open === 'new' ? (
        <ItemForm kind={kind} start={EMPTY} onCancel={() => setOpen(null)} onSave={(f) => add(f).then((ok) => ok && setOpen(null))} />
      ) : (
        <button className="secondary" onClick={() => setOpen('new')}>+ Add {items.length ? 'another' : 'a'} {info.noun}</button>
      )}
    </section>
  );
}

function ItemForm({ kind, start, onSave, onCancel }: { kind: ItemKind; start: ItemFields; onSave: (f: ItemFields) => void; onCancel: () => void }) {
  const info = KIND_INFO[kind];
  const [title, setTitle] = useState(start.title);
  const [place, setPlace] = useState(start.place ?? '');
  const [from, setFrom] = useState(start.startYear ? String(start.startYear) : '');
  const [to, setTo] = useState(start.endYear ? String(start.endYear) : '');
  const [detail, setDetail] = useState(start.detail ?? '');
  const [url, setUrl] = useState(start.url ?? '');
  const year = (set: (s: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/\D/g, '').slice(0, 4));
  return (
    <form
      className="alumni-item-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ title, place: place || null, startYear: toYear(from), endYear: toYear(to), detail: detail || null, url: url || null });
      }}
    >
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={info.title} />
      <input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={120} placeholder={info.place} />
      <div className="years">
        <input inputMode="numeric" value={from} onChange={year(setFrom)} placeholder="From (year)" aria-label="From year" />
        <input inputMode="numeric" value={to} onChange={year(setTo)} placeholder="To (blank: still there)" aria-label="To year" />
      </div>
      <textarea rows={2} value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={1000} placeholder="More about it (optional)" />
      <input value={url} onChange={(e) => setUrl(e.target.value)} maxLength={300} placeholder="Link, https://… (optional)" inputMode="url" />
      <button type="submit" disabled={!title.trim()}>Save</button> <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
    </form>
  );
}

function PinForm() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  if (!open) return <button className="link" onClick={() => setOpen(true)}>Change my PIN</button>;
  return (
    <form
      className="alumni-form"
      onSubmit={(e) => {
        e.preventDefault();
        alumniChangePin(current, next).then(
          () => (setMsg('PIN changed. Use the new one next time.'), setCurrent(''), setNext('')),
          (err) => setMsg(errorText(err)),
        );
      }}
    >
      <h2 className="label">Change my PIN</h2>
      <label>
        Current PIN
        <input type="password" inputMode="numeric" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value.replace(/\D/g, ''))} maxLength={PIN_MAX} />
      </label>
      <label>
        New PIN ({PIN_MIN} to {PIN_MAX} digits)
        <input type="password" inputMode="numeric" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value.replace(/\D/g, ''))} maxLength={PIN_MAX} />
      </label>
      <button type="submit" disabled={!current || !pinOk(next)}>Change PIN</button>
      {msg && <p className="hint">{msg}</p>}
    </form>
  );
}
