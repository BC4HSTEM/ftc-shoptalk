import { useEffect, useRef, useState } from 'react';
import { buzz, pickVideoType } from '../media';

type Props = { maxSeconds: number; onVideo: (blob: Blob) => void; onClose: () => void };

/**
 * A short video, recorded in the app: back camera, about 720p, about 2.5 Mbps, so 30 seconds is roughly 10 MB.
 * Stops on its own at maxSeconds. The video stays on the phone until the note is saved and sent.
 */
export function VideoRecorder({ maxSeconds, onVideo, onClose }: Props) {
  const view = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const startedAt = useRef(0);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true })
      .then((s) => {
        if (!live) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (view.current) view.current.srcObject = s;
        setReady(true);
      })
      .catch((e: Error) =>
        setError(e.name === 'NotAllowedError' ? 'Camera blocked. Allow the camera and microphone in your browser settings.' : 'Could not start the camera on this device.'),
      );
    return () => {
      live = false;
      window.clearInterval(timer.current);
      if (recorder.current?.state === 'recording') {
        recorder.current.onstop = null;
        recorder.current.stop();
      }
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function start() {
    if (!stream.current) return;
    const type = pickVideoType();
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream.current, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 96_000 });
    } catch {
      setError('This browser can’t record video. Use 🎞 Library to pick a video from the phone’s camera app.');
      return;
    }
    chunks.current = [];
    rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(chunks.current, { type: (rec.mimeType || type || 'video/webm').split(';')[0] });
      if (blob.size > 0) onVideo(blob);
      onClose();
    };
    rec.start(1000);
    recorder.current = rec;
    startedAt.current = Date.now();
    setRecording(true);
    buzz(30);
    timer.current = window.setInterval(() => {
      const s = (Date.now() - startedAt.current) / 1000;
      setElapsed(s);
      if (s >= maxSeconds) stop();
    }, 200);
  }

  function stop() {
    window.clearInterval(timer.current);
    if (recorder.current?.state === 'recording') {
      recorder.current.stop();
      buzz(30);
    }
  }

  return (
    <div className="video-recorder" role="dialog" aria-label="Record a short video">
      <video ref={view} autoPlay muted playsInline />
      {error && <p className="error">{error}</p>}
      <div className="video-controls">
        <button className="link" onClick={onClose} disabled={recording}>Cancel</button>
        {recording ? (
          <button className="rec on" onClick={stop}>■ Stop · {Math.floor(maxSeconds - elapsed)} s</button>
        ) : (
          <button className="rec" onClick={start} disabled={!ready}>● Record (up to {maxSeconds} s)</button>
        )}
      </div>
    </div>
  );
}
