/**
 * Offline-first capture queue, stored in IndexedDB.
 * Everything is saved on the phone first, then sent when there is a connection.
 * Audio never leaves the phone in v1: it is transcribed on the device in a later milestone.
 */
import { createStore, entries, get, set } from 'idb-keyval';
import type { Capture } from '../shared/capture';

export type PhotoState = 'pending' | 'uploaded' | 'on-phone';
export type QueuedCapture = {
  meta: Capture;
  audio: Blob | null;
  photos: Blob[];
  photoStates: PhotoState[];
  status: 'queued' | 'sent' | 'rejected';
  error?: string;
};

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
  await set(item.meta.id, { ...item, status: 'queued', photoStates: item.photos.map(() => 'pending') } satisfies QueuedCapture, store);
  changed();
  void flush();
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

async function save(item: QueuedCapture) {
  await set(item.meta.id, item, store);
  changed();
}

export const getQueued = (id: string) => get<QueuedCapture>(id, store);

/** Retry when the connection comes back and whenever the app opens. */
export function startAutoFlush() {
  addEventListener('online', () => void flush());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void flush());
  void flush();
}
