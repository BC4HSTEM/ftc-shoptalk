import { useEffect, useRef, useState } from 'react';
import { createStore, del, get, set } from 'idb-keyval';
import { getSpeechModel } from '../queue';
import { navigate } from '../router';
import { pickAudioType } from '../media';
import { giveModelConsent, hasModelConsent, MODEL_MB, modelState, onModelState, toWhisperSamples, transcribeSamples, type ModelState } from '../transcribe';
import { cleanPiece, formatPractice, isQuiet, PIECE_SECONDS, practiceKey, type ListenPiece } from '../../shared/listen';

const store = createStore('shoptalk-listen', 'practice');

type WakeLock = { release(): Promise<void> };

/**
 * Practice listener, step 1 (mentors only): this device listens through practice and writes down what it hears.
 * Every two minutes the recording so far is transcribed here and then thrown away. The text stays on this device.
 */
export function Listen() {
  const [pieces, setPieces] = useState<ListenPiece[]>([]);
  const [listening, setListening] = useState(false);
  const [working, setWorking] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState<ModelState>(modelState);
  const [consent, setConsent] = useState(hasModelConsent);
  const [since, setSince] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const key = useRef(practiceKey(new Date()));
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const wake = useRef<WakeLock | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const on = useRef(false);

  useEffect(() => onModelState(setModel), []);
  useEffect(() => {
    void get<ListenPiece[]>(key.current, store).then((p) => p && setPieces(p));
    return () => stopListening();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!listening) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [listening]);

  /** Turn one finished piece into text, one at a time, then drop its audio. */
  function handlePiece(audio: Blob, startedAt: string, endedAt: string) {
    setWorking((n) => n + 1);
    chain.current = chain.current.then(async () => {
      try {
        const samples = await toWhisperSamples(audio);
        if (isQuiet(samples)) return;
        const text = cleanPiece(await transcribeSamples(samples, getSpeechModel()));
        if (!text) return;
        const piece = { startedAt, endedAt, text };
        const next = [...((await get<ListenPiece[]>(key.current, store)) ?? []), piece];
        await set(key.current, next, store);
        setPieces(next);
      } catch (e) {
        setError(`A piece could not be turned into text: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setWorking((n) => n - 1);
      }
    });
  }

  /** Record one piece; when it stops, start the next while this one is transcribed. */
  function recordPiece() {
    if (!stream.current || !on.current) return;
    const type = pickAudioType();
    const rec = new MediaRecorder(stream.current, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    const startedAt = new Date().toISOString();
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const audio = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' });
      chunks.length = 0;
      if (audio.size) handlePiece(audio, startedAt, new Date().toISOString());
      recordPiece();
    };
    rec.start(1000);
    recorder.current = rec;
    timer.current = window.setTimeout(() => rec.state !== 'inactive' && rec.stop(), PIECE_SECONDS * 1000);
  }

  async function startListening() {
    setError(null);
    try {
      // No noise suppression: it is tuned for one voice close to the phone, not a room.
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    } catch (e) {
      setError((e as Error).name === 'NotAllowedError' ? 'Microphone blocked. Allow it in your browser settings.' : 'Could not start the microphone on this device.');
      return;
    }
    key.current = practiceKey(new Date());
    on.current = true;
    setListening(true);
    setSince(Date.now());
    try {
      wake.current = (await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<WakeLock> } }).wakeLock?.request('screen')) ?? null;
    } catch {
      wake.current = null; // the screen may sleep; the browser then pauses the microphone
    }
    recordPiece();
  }

  function stopListening() {
    on.current = false;
    window.clearTimeout(timer.current);
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop(); // its last piece is still transcribed
    recorder.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void wake.current?.release();
    wake.current = null;
    setListening(false);
    setSince(null);
  }

  async function clearPractice() {
    if (!confirm('Delete today’s practice text from this device?')) return;
    await del(key.current, store);
    setPieces([]);
  }

  const minutes = since ? Math.floor((now - since) / 60000) : 0;
  const mb = MODEL_MB[getSpeechModel()] ?? 80;

  return (
    <main>
      <button className="link" onClick={() => navigate('/')}>‹ Home</button>
      <h1>Practice listener</h1>
      <p className="hint">
        This device writes down what it hears during practice. Every two minutes the recording is turned into text here and the audio is deleted.
        The text stays on this device: nothing is sent and no AI reads it.
      </p>

      {!consent ? (
        <div className="voice-banner">
          <strong>Speech model needed</strong>
          <p>A one-time download of about {mb} MB. Wi-Fi is best.</p>
          <button onClick={() => { giveModelConsent(); setConsent(true); }}>Download when I start</button>
        </div>
      ) : listening ? (
        <div className="voice-banner listening">
          <strong>🔴 Listening · {minutes} min</strong>
          <p>Tell the team the listener is on. Keep this screen open and the device plugged in.</p>
          <button className="secondary" onClick={stopListening}>Stop listening</button>
        </div>
      ) : (
        <button onClick={() => void startListening()}>Start listening</button>
      )}

      {model.phase === 'downloading' && (
        <p className="hint">Downloading the speech model… {model.total ? Math.round((100 * model.loaded) / model.total) : 0}%</p>
      )}
      {working > 0 && <p className="hint">Turning {working} piece{working === 1 ? '' : 's'} into text…</p>}
      {error && <p className="error">{error}</p>}

      <section>
        <h2>Today</h2>
        {pieces.length === 0 ? (
          <p className="note">Nothing yet.</p>
        ) : (
          <>
            <ul className="today">
              {pieces.map((p) => (
                <li key={p.startedAt}>
                  <div>
                    <small>
                      {new Date(p.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}–
                      {new Date(p.endedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </small>
                    <p>{p.text}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="voice-actions">
              <button className="secondary" onClick={() => void navigator.clipboard.writeText(formatPractice(pieces)).then(() => alert('Copied.'))}>Copy all</button>
              <button className="secondary" onClick={() => void clearPractice()}>Delete today’s text</button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
