import { useEffect, useState } from 'react';
import { getAuthor, setAuthor, type PublicConfig } from '../api';
import { Recorder } from '../components/Recorder';
import { NamePicker } from '../components/NamePicker';
import { QueueList } from '../components/QueueList';
import { MediaPicker } from '../components/MediaPicker';
import { buzz } from '../media';
import { enqueue } from '../queue';
import { navigate } from '../router';
import { MissionChips } from '../components/MissionChips';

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
  const [videos, setVideos] = useState<Blob[]>([]);
  const [note, setNote] = useState('');
  const [missions, setMissions] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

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
  const canSend = Boolean(step) && (audio || photos.length > 0 || videos.length > 0 || note.trim());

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
        videoCount: videos.length,
        missions,
      },
      audio,
      photos,
      videos,
    });
    buzz([30, 60, 30]);
    setAudio(null);
    setPhotos([]);
    setVideos([]);
    setNote('');
    setMissions([]);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  return (
    <main className="capture">
      <header className="capture-head" style={{ borderColor: robot.color }}>
        <button className="link" onClick={() => navigate('/')}>‹ {config.words?.robots ?? 'Robots'}</button>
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

      {(config.missions ?? []).length > 0 && (
        <section>
          <h2 className="label">Missions (if it's about any)</h2>
          <MissionChips missions={config.missions ?? []} picked={missions} onChange={setMissions} />
        </section>
      )}

      <section>
        <h2 className="label">{config.words?.topic ?? 'Subsystem'}</h2>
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
            <MediaPicker config={config} photos={photos} setPhotos={setPhotos} videos={videos} setVideos={setVideos} />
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
