import { useEffect, useRef, useState } from 'react';
import type { PublicConfig } from '../api';
import { downscalePhoto, videoProblem } from '../media';
import { VideoRecorder } from './VideoRecorder';

type Props = {
  config: PublicConfig;
  photos: Blob[];
  setPhotos: (fn: (p: Blob[]) => Blob[]) => void;
  videos: Blob[];
  setVideos: (fn: (v: Blob[]) => Blob[]) => void;
};

/**
 * Photos and short videos for a note: 📷 opens the camera, 🎞 Library picks photos or videos already on the
 * phone (or files on a laptop, such as a Dashboard snapshot), 🎬 records a short video in the app.
 * Nothing is public until a mentor approves it.
 */
export function MediaPicker({ config, photos, setPhotos, videos, setVideos }: Props) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const maxPhotos = config.capture.maxPhotos;
  const maxVideos = config.capture.maxVideos ?? 2;
  const maxSeconds = config.capture.maxVideoSeconds ?? 30;
  const roomForPhotos = photos.length < maxPhotos;
  const roomForVideos = videos.length < maxVideos;

  async function add(files: FileList | null) {
    setProblem(null);
    if (!files) return;
    const list = [...files];
    const images = list.filter((f) => f.type.startsWith('image/')).slice(0, maxPhotos - photos.length);
    const shrunk = await Promise.all(images.map((f) => downscalePhoto(f)));
    if (shrunk.length) setPhotos((p) => [...p, ...shrunk].slice(0, maxPhotos));
    const clips = list.filter((f) => f.type.startsWith('video/'));
    const ok: Blob[] = [];
    for (const f of clips.slice(0, maxVideos - videos.length)) {
      const why = await videoProblem(f, maxSeconds);
      if (why) setProblem(why);
      else ok.push(f);
    }
    if (ok.length) setVideos((v) => [...v, ...ok].slice(0, maxVideos));
    if (clips.length > maxVideos - videos.length) setProblem(`Up to ${maxVideos} videos per note.`);
    for (const i of [camera.current, library.current]) if (i) i.value = '';
  }

  const accept = [roomForPhotos && 'image/*', roomForVideos && 'video/*'].filter(Boolean).join(',');
  return (
    <>
      <div className="photos">
        {photos.map((p, i) => (
          <Thumb key={`p${i}`} blob={p} onRemove={() => setPhotos((ps) => ps.filter((_, j) => j !== i))} />
        ))}
        {videos.map((v, i) => (
          <Thumb key={`v${i}`} blob={v} video onRemove={() => setVideos((vs) => vs.filter((_, j) => j !== i))} />
        ))}
        {roomForPhotos && (
          <button type="button" className="add-photo" onClick={() => camera.current?.click()}>
            📷<span>Photo</span>
          </button>
        )}
        {roomForVideos && (
          <button type="button" className="add-photo" onClick={() => setRecording(true)}>
            🎬<span>Video</span>
          </button>
        )}
        {accept && (
          <button type="button" className="add-photo" onClick={() => library.current?.click()} title="Pick photos or videos already on this phone or computer">
            🎞<span>Library</span>
          </button>
        )}
      </div>
      {problem && <p className="error">{problem}</p>}
      <p className="hint small">Photos and videos stay with the team until a mentor approves them for the website. Videos: up to {maxSeconds} s, never in Canva.</p>
      <input ref={camera} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => void add(e.target.files)} />
      <input ref={library} type="file" accept={accept || 'image/*'} multiple hidden onChange={(e) => void add(e.target.files)} />
      {recording && <VideoRecorder maxSeconds={maxSeconds} onVideo={(b) => setVideos((v) => [...v, b].slice(0, maxVideos))} onClose={() => setRecording(false)} />}
    </>
  );
}

function Thumb({ blob, video, onRemove }: { blob: Blob; video?: boolean; onRemove: () => void }) {
  const [url] = useState(() => URL.createObjectURL(blob));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className={`thumb${video ? ' video' : ''}`}>
      {video ? <video src={url} controls playsInline preload="metadata" /> : <img src={url} alt="" />}
      <button type="button" onClick={onRemove} aria-label={video ? 'Remove video' : 'Remove photo'}>×</button>
    </div>
  );
}
