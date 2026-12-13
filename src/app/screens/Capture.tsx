import { useEffect, useRef, useState } from 'react';
import { getAuthor, setAuthor, type PublicConfig } from '../api';
import { Recorder } from '../components/Recorder';
import { NamePicker } from '../components/NamePicker';
import { QueueList } from '../components/QueueList';
import { downscalePhoto, buzz } from '../media';
import { enqueue } from '../queue';
import { navigate } from '../router';

type Props = { config: PublicConfig; robotId: string; subsystemId?: string };

export function Capture({ config, robotId, subsystemId }: Props) {
  const robot = config.robots.find((r) => r.id === robotId);
  const subsystems = config.subsystems.filter((s) => !s.robots || s.robots.includes(robotId));
  const [author, setAuthorState] = useState(getAuthor);
  const [stepId, setStepId] = useState<string | null>(null);
  const [subId, setSubId] = useState<string | undefined>(subsystemId);
  const [track, setTrack] = useState<'build' | 'dev'>('build');
  const [audio, setAudio] = useState<Blob | null>(null);
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => setSubId(subsystemId), [subsystemId]);

  if (!robot) {
    return (
      <main className="center">
        <p>Unknown robot "{robotId}".</p>
        <button onClick={() => navigate('/')}>Pick a robot</button>
      </main>
    );
  }
  if (!author) return <NamePicker onPicked={setAuthorState} />;

  const step = config.process.steps.find((s) => s.id === stepId);
  const canSend = Boolean(step) && (audio || photos.length > 0 || note.trim());

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    const room = config.capture.maxPhotos - photos.length;
    const shrunk = await Promise.all([...files].slice(0, room).map((f) => downscalePhoto(f)));
    setPhotos((p) => [...p, ...shrunk]);
    if (fileInput.current) fileInput.current.value = '';
  }

  async function send() {
    if (!step || !author) return;
    await enqueue({
      meta: {
        id: crypto.randomUUID(),
        robotId,
        subsystemId: subId,
        stepId: step.id,
        authorId: author.id,
        capturedAt: new Date().toISOString(),
        note: note.trim() || undefined,
        hasAudio: Boolean(audio),
        track,
        photoCount: photos.length,
      },
      audio,
      photos,
    });
    buzz([30, 60, 30]);
    setAudio(null);
    setPhotos([]);
    setNote('');
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  return (
    <main className="capture">
      <header className="capture-head" style={{ borderColor: robot.color }}>
        <button className="link" onClick={() => navigate('/')}>‹ Robots</button>
        <strong style={{ color: robot.color }}>{robot.name}</strong>
        <button
          className="link"
          onClick={() => {
            setAuthor(null);
            setAuthorState(null);
          }}
          title="Change name"
        >
          {author.name} ✎
        </button>
      </header>

      <section>
        <h2 className="label">Subsystem</h2>
        <div className="chips">
          {subsystems.map((s) => (
            <button key={s.id} className={`chip ${subId === s.id ? 'on' : ''}`} onClick={() => setSubId(subId === s.id ? undefined : s.id)}>
              {s.name}
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="chips">
          <button className={`chip ${track === 'build' ? 'on' : ''}`} onClick={() => setTrack('build')}>Build (hardware)</button>
          <button className={`chip ${track === 'dev' ? 'on' : ''}`} onClick={() => setTrack('dev')}>Dev (code)</button>
          <button className="chip" onClick={() => navigate(`/measure/${robotId}${subId ? `/${subId}` : ''}`)}>📏 Measurement</button>
        </div>
      </section>

      <section>
        <h2 className="label">Which step?</h2>
        <div className="step-picker">
          {config.process.steps.map((s) => (
            <button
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
          <div className="coach" style={{ borderColor: step.color }}>
            <strong>{step.name}</strong>
            <ul>
              {step.prompts.map((p) => (
                <li key={p.id}>
                  {p.label}
                  {p.required && ' *'}
                  {p.hint && <span> · {p.hint}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {step && (
        <>
          <section>
            <Recorder maxSeconds={config.capture.maxVoiceSeconds} color={step.color} audio={audio} onAudio={setAudio} />
          </section>

          <section>
            <div className="photos">
              {photos.map((p, i) => (
                <PhotoThumb key={i} blob={p} onRemove={() => setPhotos((ps) => ps.filter((_, j) => j !== i))} />
              ))}
              {photos.length < config.capture.maxPhotos && (
                <button className="add-photo" onClick={() => fileInput.current?.click()}>
                  📷<span>Photo</span>
                </button>
              )}
            </div>
            <input ref={fileInput} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => void addPhotos(e.target.files)} />
          </section>

          <section>
            <textarea placeholder="Or type a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          </section>

          <button className="send" disabled={!canSend} onClick={() => void send()} style={{ background: step.color }}>
            Save {step.letter} note
          </button>
        </>
      )}

      {saved && <p className="toast">Saved ✓ It will send when there's a connection.</p>}

      <QueueList config={config} robotId={robotId} />
    </main>
  );
}

function PhotoThumb({ blob, onRemove }: { blob: Blob; onRemove: () => void }) {
  const [url] = useState(() => URL.createObjectURL(blob));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className="thumb">
      <img src={url} alt="" />
      <button onClick={onRemove} aria-label="Remove photo">×</button>
    </div>
  );
}
