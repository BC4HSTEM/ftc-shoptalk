/**
 * Offline-first capture queue, stored in IndexedDB.
 * Everything is saved on the phone first, then sent when there is a connection.
 * Audio never leaves the phone: it is transcribed on the device (transcribe.ts), the text is sent, and the
 * recording is then deleted from the phone too. Photos and short videos are uploaded as they are (they wait
 * for a mentor's approval before anything is public).
 */
import { createStore, entries, get, set } from 'idb-keyval';
import type { Capture } from '../shared/capture';
import { videoUploadType } from './media';
import { hasModelConsent, transcribe } from './transcribe';

export type PhotoState = 'pending' | 'uploaded' | 'on-phone';
/** none: no voice note. pending: waiting for the speech model. working, done, failed: as they say. */
export type TranscriptState = 'none' | 'pending' | 'working' | 'done' | 'failed';
export type QueuedCapture = {
  meta: Capture;
  audio: Blob | null;
  photos: Blob[];
  photoStates: PhotoState[];
  /** Short videos (older queue entries have none). */
  videos?: Blob[];
  videoStates?: PhotoState[];
  status: 'queued' | 'sent' | 'rejected';
  error?: string;
  transcriptState?: TranscriptState;
  transcript?: string;
  transcriptSent?: boolean;
  transcriptError?: string;
};

/** Captures saved before transcription existed have no state: work it out from the audio. */
export const transcriptStateOf = (i: QueuedCapture): TranscriptState => i.transcriptState ?? (i.audio ? 'pending' : 'none');

const store = createStore('shoptalk', 'captures');

/**
 * Recordings and photos are stored as plain bytes, not Blobs. Safari can lose a Blob kept in IndexedDB: reading
 * it back fails with "NotFoundError: The object can not be found here". Bytes always read back.
 */
export type StoredBytes = { bytes: ArrayBuffer; type: string };
type Stored = Omit<QueuedCapture, 'audio' | 'photos' | 'videos'> & {
  audio: StoredBytes | Blob | null;
  photos: (StoredBytes | Blob)[];
  videos?: (StoredBytes | Blob)[];
};

const isBlob = (v: unknown): v is Blob => typeof Blob !== 'undefined' && v instanceof Blob;
export const toBytes = async (b: Blob): Promise<StoredBytes> => ({ bytes: await b.arrayBuffer(), type: b.type });
/** Older entries may still hold Blobs; they are returned as they are. */
export const fromBytes = (v: StoredBytes | Blob): Blob => (isBlob(v) ? v : new Blob([v.bytes], { type: v.type }));

/** A Blob Safari already lost cannot be read: keep it as it is rather than fail the whole save. */
export const toBytesOrKeep = (b: Blob): Promise<StoredBytes | Blob> => toBytes(b).catch(() => b);

async function toStored(item: QueuedCapture): Promise<Stored> {
  return {
    ...item,
    audio: item.audio && (await toBytesOrKeep(item.audio)),
    photos: await Promise.all(item.photos.map(toBytesOrKeep)),
    videos: await Promise.all((item.videos ?? []).map(toBytesOrKeep)),
  };
}
function fromStored(v: Stored): QueuedCapture {
  const videos = (v.videos ?? []).map(fromBytes);
  return { ...v, audio: v.audio && fromBytes(v.audio), photos: v.photos.map(fromBytes), videos, videoStates: v.videoStates ?? videos.map(() => 'pending') };
}
const listeners = new Set<() => void>();
export const onQueueChange = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const changed = () => listeners.forEach((fn) => fn());

export async function enqueue(item: Omit<QueuedCapture, 'status' | 'photoStates' | 'videoStates'>) {
  const videos = item.videos ?? [];
  await set(
    item.meta.id,
    await toStored({
      ...item,
      videos,
      status: 'queued',
      photoStates: item.photos.map(() => 'pending'),
      videoStates: videos.map(() => 'pending'),
      transcriptState: item.audio ? 'pending' : 'none',
    }),
    store,
  );
  changed();
  void flush();
  void transcribePending();
}

export async function listQueue(): Promise<QueuedCapture[]> {
  const all = await entries<string, Stored>(store);
  return all.map(([, v]) => fromStored(v)).sort((a, b) => b.meta.capturedAt.localeCompare(a.meta.capturedAt));
}

let flushing: Promise<void> | null = null;
/** Send everything still waiting. Safe to call often; only one flush runs at a time. */
export function flush(): Promise<void> {
  flushing ??= doFlush().finally(() => (flushing = null));
  return flushing;
}

async function doFlush() {
  if (!navigator.onLine) return;
  for (const item of await listQueue()) {
    if (item.status === 'rejected') continue;
    try {
      if (item.status === 'queued') {
        const r = await fetch('/api/captures', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(item.meta),
        });
        if (r.status === 400) {
          const body = (await r.json().catch(() => ({}))) as { errors?: string[] };
          item.status = 'rejected';
          item.error = body.errors?.join('; ') ?? 'Rejected by server';
        } else if (!r.ok) {
          continue; // server trouble: try again later
        } else {
          item.status = 'sent';
          if (item.meta.note?.trim()) askForDraft(item.meta.id); // a voice note asks once its words are sent
        }
        await save(item);
      }
      if (item.status === 'sent') await uploadPhotos(item);
      if (item.status === 'sent') await uploadVideos(item);
      if (item.status === 'sent' && item.transcriptState === 'done' && !item.transcriptSent) await sendTranscript(item);
    } catch {
      return; // network dropped: stop and retry on the next 'online' event
    }
  }
}

async function uploadPhotos(item: QueuedCapture) {
  for (let n = 0; n < item.photos.length; n++) {
    if (item.photoStates[n] !== 'pending') continue;
    const r = await fetch(`/api/captures/${item.meta.id}/photos/${n}`, {
      method: 'PUT',
      headers: { 'content-type': 'image/jpeg' },
      body: item.photos[n],
    });
    if (r.ok) item.photoStates[n] = 'uploaded';
    else if (r.status === 501) item.photoStates[n] = 'on-phone'; // server has no photo storage
    else continue;
    await save(item);
  }
}

async function uploadVideos(item: QueuedCapture) {
  const videos = item.videos ?? [];
  const states = (item.videoStates ??= videos.map(() => 'pending'));
  for (let n = 0; n < videos.length; n++) {
    if (states[n] !== 'pending') continue;
    const r = await fetch(`/api/captures/${item.meta.id}/videos/${n}`, {
      method: 'PUT',
      headers: { 'content-type': videoUploadType(videos[n].type) ?? 'video/mp4' },
      body: videos[n],
    });
    if (r.ok) states[n] = 'uploaded';
    else if (r.status === 501 || r.status === 413 || r.status === 415) states[n] = 'on-phone'; // no storage, or the server won't take it
    else continue;
    await save(item);
  }
}

async function sendTranscript(item: QueuedCapture) {
  const r = await fetch(`/api/captures/${item.meta.id}/transcript`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: item.transcript ?? '' }),
  });
  if (!r.ok) return; // try again on the next flush
  item.transcriptSent = true;
  await save(item);
  askForDraft(item.meta.id);
}

/**
 * Ask the server to sort the note into PARTY steps with AI. Not awaited: it takes 10-30 s and the queue moves on.
 * If the phone closes first (or the AI is off), nothing is lost: the server drafts missed notes every 10 minutes.
 */
function askForDraft(id: string) {
  void fetch(`/api/captures/${id}/draft`, { method: 'POST' }).catch(() => undefined);
}

// ---------------------------------------------------------------- on-device transcription

let speechModel = 'whisper-base.en';
/** Set from the team config when the app starts. */
export const setSpeechModel = (model: string) => (speechModel = model);
export const getSpeechModel = () => speechModel;

let transcribing: Promise<void> | null = null;
/** Transcribe saved voice notes one at a time, oldest first. Needs the phone's OK to download the model. */
export function transcribePending(): Promise<void> {
  if (!hasModelConsent()) return Promise.resolve();
  transcribing ??= doTranscribe().finally(() => (transcribing = null));
  return transcribing;
}

async function doTranscribe() {
  const items = (await listQueue()).reverse().filter((i) => i.audio && ['pending', 'working'].includes(transcriptStateOf(i)));
  for (const item of items) {
    item.transcriptState = 'working';
    await save(item);
    try {
      item.transcript = await transcribe(item.audio!, speechModel);
      item.transcriptState = 'done';
      item.audio = null; // the words are kept; the recording is deleted from the phone
      delete item.transcriptError;
    } catch (e) {
      item.transcriptState = 'failed';
      item.transcriptError = e instanceof Error ? e.message : String(e);
    }
    await save(item);
  }
  void flush();
}

/** Try failed transcriptions again (e.g. after the model download was interrupted). */
export async function retryTranscripts() {
  for (const item of await listQueue()) {
    if (item.transcriptState === 'failed' && item.audio) {
      item.transcriptState = 'pending';
      await save(item);
    }
  }
  return transcribePending();
}

/** Stop trying on notes that cannot be transcribed: the recording stays on this phone, without text. */
export async function keepAudioOnly() {
  for (const item of await listQueue()) {
    if (item.transcriptState === 'failed') {
      item.transcriptState = 'none';
      await save(item);
    }
  }
}

async function save(item: QueuedCapture) {
  await set(item.meta.id, await toStored(item), store);
  changed();
}

export const getQueued = async (id: string) => {
  const v = await get<Stored>(id, store);
  return v && fromStored(v);
};

/** Retry when the connection comes back and whenever the app opens. */
export function startAutoFlush() {
  addEventListener('online', () => void flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    void flush();
    void transcribePending();
  });
  void flush();
  void transcribePending();
}
