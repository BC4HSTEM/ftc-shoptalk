/**
 * Offline-first capture queue, stored in IndexedDB.
 * Everything is saved on the phone first, then sent when there is a connection.
 * Audio never leaves the phone: it is transcribed on the device (transcribe.ts), the text is sent, and the
 * recording is then deleted from the phone too.
 */
import { createStore, entries, get, set } from 'idb-keyval';
import type { Capture } from '../shared/capture';
import { hasModelConsent, transcribe } from './transcribe';

export type PhotoState = 'pending' | 'uploaded' | 'on-phone';
/** none: no voice note. pending: waiting for the speech model. working, done, failed: as they say. */
export type TranscriptState = 'none' | 'pending' | 'working' | 'done' | 'failed';
export type QueuedCapture = {
  meta: Capture;
  audio: Blob | null;
  photos: Blob[];
  photoStates: PhotoState[];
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
const listeners = new Set<() => void>();
export const onQueueChange = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const changed = () => listeners.forEach((fn) => fn());

export async function enqueue(item: Omit<QueuedCapture, 'status' | 'photoStates'>) {
  await set(
    item.meta.id,
    { ...item, status: 'queued', photoStates: item.photos.map(() => 'pending'), transcriptState: item.audio ? 'pending' : 'none' } satisfies QueuedCapture,
    store,
  );
  changed();
  void flush();
  void transcribePending();
}

export async function listQueue(): Promise<QueuedCapture[]> {
  const all = await entries<string, QueuedCapture>(store);
  return all.map(([, v]) => v).sort((a, b) => b.meta.capturedAt.localeCompare(a.meta.capturedAt));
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
        }
        await save(item);
      }
      if (item.status === 'sent') await uploadPhotos(item);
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

async function sendTranscript(item: QueuedCapture) {
  const r = await fetch(`/api/captures/${item.meta.id}/transcript`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: item.transcript ?? '' }),
  });
  if (!r.ok) return; // try again on the next flush
  item.transcriptSent = true;
  await save(item);
}

// ---------------------------------------------------------------- on-device transcription

let speechModel = 'whisper-base.en';
/** Set from the team config when the app starts. */
export const setSpeechModel = (model: string) => (speechModel = model);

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
  await set(item.meta.id, item, store);
  changed();
}

export const getQueued = (id: string) => get<QueuedCapture>(id, store);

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
