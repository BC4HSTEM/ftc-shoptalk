import { useEffect, useRef, useState } from 'react';
import { createStore, del, get, set } from 'idb-keyval';
import { getSpeechModel } from '../queue';
import { navigate } from '../router';
import { api, errorText, type ApiError } from '../api';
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
  /** The last finished piece: when, and whether it became text. Shows the listener is still going. */
  /** Whether pieces also go to the team's Google Doc (null until ShopTalk answers), and why the last send failed. */
  const [docOn, setDocOn] = useState<boolean | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const sending = useRef(false);
  const docOnNow = useRef<boolean | null>(null); // docOn for callbacks made before it was known
  const [last, setLast] = useState<{ at: string; what: 'text' | 'quiet' | 'nothing' } | null>(null);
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
    api<{ on: boolean }>('/api/admin/listen/doc').then(
      (r) => {
        setDocOn(r.on);
        docOnNow.current = r.on;
        if (r.on) void sendWaiting();
      },
      () => {
        setDocOn(false);
        docOnNow.current = false;
      },
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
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
        if (isQuiet(samples)) return setLast({ at: endedAt, what: 'quiet' });
        const text = cleanPiece(await transcribeSamples(samples, getSpeechModel()));
        setLast({ at: endedAt, what: text ? 'text' : 'nothing' });
        if (!text) return;
        const piece = { startedAt, endedAt, text };
        const next = [...((await get<ListenPiece[]>(key.current, store)) ?? []), piece];
        await set(key.current, next, store);
        setPieces(next);
        void sendWaiting();
      } catch (e) {
        setError(`A piece could not be turned into text: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setWorking((n) => n - 1);
      }
    });
  }

  /**
   * Sends today's pieces that haven't reached the team's Google Doc yet, oldest first. One that fails stays waiting
   * and goes with the next piece (or the watchdog, every 15 seconds), so a Wi-Fi drop loses nothing.
   */
  async function sendWaiting() {
    if (sending.current || !docOnNow.current) return;
    sending.current = true;
    try {
      for (;;) {
        const all = (await get<ListenPiece[]>(key.current, store)) ?? [];
        const i = all.findIndex((p) => !p.sent);
        if (i < 0) break;
        const { startedAt, endedAt, text } = all[i];
        try {
          await api('/api/admin/listen/pieces', { body: { startedAt, endedAt, text } });
        } catch (e) {
          const status = (e as ApiError).status;
          if (status === 503) {
            setDocOn(false);
            docOnNow.current = false;
          }
          setDocError(status === 401 || status === 403 ? 'Mentor mode ended: unlock it again to send to the team doc.' : errorText(e));
          break;
        }
        const now = (await get<ListenPiece[]>(key.current, store)) ?? [];
        const marked = now.map((p) => (p.startedAt === startedAt ? { ...p, sent: true } : p));
        await set(key.current, marked, store);
        setPieces(marked);
        setDocError(null);
      }
    } finally {
      sending.current = false;
    }
  }

  /** Record one piece; when it stops, start the next while this one is transcribed. */
  function recordPiece() {
    if (!stream.current || !on.current) return;
    const type = pickAudioType();
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream.current, type ? { mimeType: type } : undefined);
    } catch {
      recorder.current = null; // the microphone went away: the watchdog opens it again
      return;
    }
    const chunks: Blob[] = [];
    const startedAt = new Date().toISOString();
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onerror = () => rec.state !== 'inactive' && rec.stop();
    rec.onstop = () => {
      window.clearTimeout(timer.current);
      const audio = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' });
      chunks.length = 0;
      if (audio.size) handlePiece(audio, startedAt, new Date().toISOString());
      if (recorder.current === rec) recorder.current = null;
      recordPiece();
    };
    try {
      rec.start(1000);
    } catch {
      recorder.current = null;
      return;
    }
    recorder.current = rec;
    timer.current = window.setTimeout(() => rec.state !== 'inactive' && rec.stop(), PIECE_SECONDS * 1000);
  }

  /** Opens the microphone. If it ends (a device change, the browser pausing it), the watchdog opens it again. */
  async function openMic(): Promise<boolean> {
    try {
      // No noise suppression: it is tuned for one voice close to the phone, not a room.
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
      if (!on.current) {
        s.getTracks().forEach((t) => t.stop());
        return false;
      }
      stream.current = s;
      return true;
    } catch (e) {
      setError((e as Error).name === 'NotAllowedError' ? 'Microphone blocked. Allow it in your browser settings.' : 'Could not start the microphone on this device.');
      return false;
    }
  }

  async function keepAwake() {
    if (!on.current || document.visibilityState !== 'visible') return;
    try {
      wake.current = (await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<WakeLock> } }).wakeLock?.request('screen')) ?? null;
    } catch {
      wake.current = null; // the screen may sleep; the browser then pauses the microphone
    }
  }

  /**
   * Every 15 seconds while listening: if the microphone ended or the recorder stopped without starting the next
   * piece, start again. Without this one lost microphone ends the listening while the screen still says it's on.
   */
  async function watchdog() {
    if (!on.current) return;
    const live = stream.current?.getAudioTracks().some((t) => t.readyState === 'live');
    if (!live) {
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
      if (!(await openMic())) return;
      setError(null);
    }
    if (!recorder.current || recorder.current.state === 'inactive') recordPiece();
    void sendWaiting();
  }

  useEffect(() => {
    if (!listening) return;
    const t = window.setInterval(() => void watchdog(), 15_000);
    // The browser drops the screen lock when the tab is hidden; take it again when it's back.
    const onVisible = () => void keepAwake();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [listening]); // eslint-disable-line react-hooks/exhaustive-deps

  async function startListening() {
    setError(null);
    on.current = true;
    if (!(await openMic())) {
      on.current = false;
      return;
    }
    key.current = practiceKey(new Date());
    setListening(true);
    setSince(Date.now());
    setLast(null);
    await keepAwake();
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
        {docOn
          ? 'The text is kept on this device and each piece also goes to the team’s Google Doc. No AI reads it.'
          : 'The text stays on this device: nothing is sent and no AI reads it.'}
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
          <p className="small">
            {last
              ? `Last piece ${new Date(last.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}: ${
                  last.what === 'text' ? 'written down' : last.what === 'quiet' ? 'too quiet, skipped' : 'no words heard'
                }.`
              : `The first piece is written down after ${PIECE_SECONDS / 60} minutes.`}
          </p>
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

      {docOn && pieces.length > 0 && (
        <p className="hint">
          {pieces.every((p) => p.sent)
            ? 'All of today’s pieces are in the team’s Google Doc.'
            : `${pieces.filter((p) => !p.sent).length} piece${pieces.filter((p) => !p.sent).length === 1 ? '' : 's'} waiting to go to the team’s Google Doc.`}
          {docError && ` (${docError})`}
        </p>
      )}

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
