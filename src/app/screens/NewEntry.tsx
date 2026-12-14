import { useRef, useState } from 'react';
import { getAuthor, type Person, type PublicConfig } from '../api';
import { NamePicker } from '../components/NamePicker';
import { downscalePhoto } from '../media';
import { enqueue } from '../queue';
import { navigate } from '../router';

/** "YYYY-MM-DDTHH:mm" in local time, for <input type="datetime-local">. */
const localNow = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

/**
 * Type a notebook entry by hand: for work done away from a QR code, at home, or on a day nobody recorded.
 * Saved through the same offline queue as captures.
 */
export function NewEntry({ config }: { config: PublicConfig }) {
  const [author, setAuthor] = useState<Person | null>(getAuthor);
  const [when, setWhen] = useState(localNow);
  const [robot, setRobot] = useState(config.robots[0].id);
  const [sub, setSub] = useState('');
  const [track, setTrack] = useState<'build' | 'dev'>('build');
  const [stepId, setStepId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [saved, setSaved] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  if (!author) return <NamePicker onPicked={setAuthor} />;
  const subsystems = config.subsystems.filter((s) => !s.robots || s.robots.includes(robot));
  const step = config.process.steps.find((s) => s.id === stepId);
  const canSave = Boolean(step) && (note.trim() || photos.length > 0) && when;

  async function save() {
    if (!step || !author) return;
    await enqueue({
      meta: {
        id: crypto.randomUUID(),
        robotId: robot,
        subsystemId: sub || undefined,
        stepId: step.id,
        authorId: author.id,
        capturedAt: new Date(when).toISOString(),
        note: note.trim() || undefined,
        hasAudio: false,
        track,
        photoCount: photos.length,
      },
      audio: null,
      photos,
    });
    setNote('');
    setPhotos([]);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  return (
    <main className="measure">
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <h1>New entry</h1>
      <p className="note">For work done away from a QR label, or a day nobody recorded. Entries can be dated in the past.</p>
      <form
        className="measure-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="wide">
          When
          <input type="datetime-local" value={when} max={localNow()} onChange={(e) => setWhen(e.target.value)} />
        </label>
        <label>
          Robot
          <select value={robot} onChange={(e) => setRobot(e.target.value)}>
            {config.robots.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label>
          Mechanism
          <select value={sub} onChange={(e) => setSub(e.target.value)}>
            <option value="">General</option>
            {subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <div className="wide chips">
          <button type="button" className={`chip ${track === 'build' ? 'on' : ''}`} onClick={() => setTrack('build')}>Build (hardware)</button>
          <button type="button" className={`chip ${track === 'dev' ? 'on' : ''}`} onClick={() => setTrack('dev')}>Dev (code)</button>
        </div>
        <div className="wide step-picker">
          {config.process.steps.map((s) => (
            <button
              type="button"
              key={s.id}
              className={`step-tile ${stepId === s.id ? 'on' : ''}`}
              style={{ background: s.color }}
              onClick={() => setStepId(s.id)}
              aria-label={s.name}
              aria-pressed={stepId === s.id}
            >
              {s.letter}
            </button>
          ))}
        </div>
        {step && (
          <div className="wide coach" style={{ borderColor: step.color }}>
            <strong>{step.name}</strong>
            <ul>
              {step.prompts.map((p) => (
                <li key={p.id}>
                  {p.label}
                  {p.hint && <span> · {p.hint}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <label className="wide">
          What happened
          <textarea rows={5} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} placeholder="Answer the questions above in a few sentences." />
        </label>
        <div className="wide photos">
          {photos.map((p, i) => (
            <button type="button" key={i} className="add-photo" onClick={() => setPhotos((ps) => ps.filter((_, j) => j !== i))} title="Remove">
              📷<span>remove</span>
            </button>
          ))}
          {photos.length < config.capture.maxPhotos && (
            <button type="button" className="add-photo" onClick={() => fileInput.current?.click()}>
              📷<span>Photo</span>
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={async (e) => {
              const files = [...(e.target.files ?? [])].slice(0, config.capture.maxPhotos - photos.length);
              const shrunk = await Promise.all(files.map((f) => downscalePhoto(f)));
              setPhotos((p) => [...p, ...shrunk]);
              e.target.value = '';
            }}
          />
        </div>
        <button type="submit" className="wide" disabled={!canSave}>Save entry</button>
      </form>
      {saved && <p className="toast">Saved ✓ It will send when there's a connection.</p>}
      <p className="note">Signed in as {author.name}. <button className="link" onClick={() => setAuthor(null)}>Change</button></p>
    </main>
  );
}
