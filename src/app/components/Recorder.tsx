import { useEffect, useRef, useState } from 'react';
import { buzz, pickAudioType } from '../media';

type Props = {
  maxSeconds: number;
  color: string;
  audio: Blob | null;
  onAudio: (blob: Blob | null) => void;
};

const RING = 2 * Math.PI * 54;

/**
 * Hold to talk; let go to stop. A quick tap switches to "tap to start, tap to stop"
 * (easier with gloves on). Stops automatically at maxSeconds.
 */
export function Recorder({ maxSeconds, color, audio, onAudio }: Props) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [tap, setTap] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const pressedAt = useRef(0);
  const tapMode = useRef(false);
  const stoppedOnPress = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const audioUrl = useRef<string | null>(null);

  const url = audio ? (audioUrl.current ??= URL.createObjectURL(audio)) : null;
  useEffect(() => {
    if (!audio && audioUrl.current) {
      URL.revokeObjectURL(audioUrl.current);
      audioUrl.current = null;
    }
  }, [audio]);
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const type = pickAudioType();
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: rec.mimeType || type || 'audio/webm' });
        if (Date.now() - startedAt.current > 700 && blob.size > 0) onAudio(blob);
      };
      rec.start(1000);
      recorder.current = rec;
      startedAt.current = Date.now();
      setRecording(true);
      setElapsed(0);
      buzz(30);
      timer.current = window.setInterval(() => {
        const s = (Date.now() - startedAt.current) / 1000;
        setElapsed(s);
        if (s >= maxSeconds - 10 && s < maxSeconds - 9.8) buzz([20, 80, 20]); // 10 s left
        if (s >= maxSeconds) stop();
      }, 200);
    } catch (e) {
      setError(
        (e as Error).name === 'NotAllowedError'
          ? 'Microphone blocked. Allow it in your browser settings.'
          : 'Could not start the microphone on this device.',
      );
    }
  }

  function stop() {
    window.clearInterval(timer.current);
    if (recorder.current && recorder.current.state !== 'inactive') {
      recorder.current.stop();
      buzz(30);
    }
    recorder.current = null;
    tapMode.current = false;
    setTap(false);
    setRecording(false);
  }

  function onPointerDown(e: React.PointerEvent) {
    e.preventDefault();
    pressedAt.current = Date.now();
    stoppedOnPress.current = recording;
    if (recording) {
      stop();
    } else {
      tapMode.current = false;
      setTap(false);
      void start();
    }
  }
  function onPointerUp() {
    if (stoppedOnPress.current) return; // this press ended a recording
    const held = Date.now() - pressedAt.current;
    // Quick tap, or released while the microphone was still starting (e.g. the permission prompt):
    // keep recording until the next tap.
    if (!tapMode.current && (held < 350 || !recorder.current)) {
      tapMode.current = true;
      setTap(true);
      return;
    }
    if (!tapMode.current) stop();
  }

  const left = Math.max(0, Math.ceil(maxSeconds - elapsed));
  const progress = Math.min(1, elapsed / maxSeconds);

  if (audio && !recording) {
    return (
      <div className="recorded">
        <audio controls src={url ?? undefined} />
        <button type="button" className="secondary" onClick={() => onAudio(null)}>
          Record again
        </button>
      </div>
    );
  }

  return (
    <div className="recorder">
      <button
        type="button"
        className={`talk ${recording ? 'live' : ''}`}
        style={{ '--step': color } as React.CSSProperties}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={recording ? 'Stop recording' : 'Hold to talk'}
      >
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="54" className="track" />
          <circle cx="60" cy="60" r="54" className="progress" strokeDasharray={RING} strokeDashoffset={RING * (1 - progress)} />
        </svg>
        <span>{recording ? `${left}s` : '🎙'}</span>
      </button>
      <p className="hint">{recording ? (tap ? 'Tap to stop' : 'Release to stop') : `Hold to talk (up to ${maxSeconds}s), or tap once`}</p>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
