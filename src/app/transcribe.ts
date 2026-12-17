/**
 * On-device transcription (milestone 4): voice note → text, without the audio leaving the phone.
 * The page talks to a Web Worker that runs Whisper; this file converts the recording and tracks progress.
 */
import type { WorkerReply, WorkerRequest } from './transcribe.worker';

export type ModelState =
  | { phase: 'idle' }
  | { phase: 'downloading'; loaded: number; total: number }
  | { phase: 'ready'; device: string }
  | { phase: 'error'; message: string };

let state: ModelState = { phase: 'idle' };
const listeners = new Set<(s: ModelState) => void>();
const setState = (s: ModelState) => {
  state = s;
  listeners.forEach((fn) => fn(s));
};
export const modelState = () => state;
export function onModelState(fn: (s: ModelState) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Approximate one-time download, shown before asking (q8 / q4 builds of each model). */
export const MODEL_MB: Record<string, number> = { 'whisper-tiny.en': 45, 'whisper-base.en': 80, 'whisper-small.en': 250 };

const CONSENT_KEY = 'shoptalk.modelConsent';
/** The speech model is big, so the phone asks once before downloading it (best on Wi-Fi). */
export const hasModelConsent = () => localStorage.getItem(CONSENT_KEY) === '1';
export const giveModelConsent = () => localStorage.setItem(CONSENT_KEY, '1');

let worker: Worker | null = null;
const waiting = new Map<string, { resolve: (t: string) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./transcribe.worker.ts', import.meta.url), { type: 'module' });
  worker.addEventListener('message', (e: MessageEvent<WorkerReply>) => {
    const m = e.data;
    if (m.type === 'progress') setState({ phase: 'downloading', loaded: m.loaded, total: m.total });
    else if (m.type === 'ready') setState({ phase: 'ready', device: m.device });
    else if (m.type === 'done') {
      waiting.get(m.id)?.resolve(m.text);
      waiting.delete(m.id);
    } else if (m.type === 'error') {
      setState({ phase: 'error', message: m.message });
      waiting.get(m.id)?.reject(new Error(m.message));
      waiting.delete(m.id);
    }
  });
  return worker;
}

/** decodeAudioData, in both its forms: some iPhone Safari versions only call back and never resolve. */
function decode(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(data, resolve, (e) => reject(e ?? new Error('decode failed')));
    p?.then(resolve, reject);
  });
}

/** Mono mix and straight-line resample: the fallback when a browser refuses a 16 kHz OfflineAudioContext. */
export function mixAndResample(channels: Float32Array[], fromRate: number, toRate: number): Float32Array {
  const n = channels[0]?.length ?? 0;
  const mono = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) mono[i] += ch[i] / channels.length;
  if (fromRate === toRate) return mono;
  const out = new Float32Array(Math.max(1, Math.floor((n * toRate) / fromRate)));
  const step = fromRate / toRate;
  for (let i = 0; i < out.length; i++) {
    const x = i * step;
    const j = Math.floor(x);
    const a = mono[j] ?? 0;
    const b = mono[j + 1] ?? a;
    out[i] = a + (b - a) * (x - j);
  }
  return out;
}

/** Any recording (webm/opus on Android, mp4/aac on iPhone) → 16 kHz mono samples, what Whisper expects. */
export async function toWhisperSamples(audio: Blob): Promise<Float32Array> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  const rate = 16_000;
  let decoded: AudioBuffer;
  try {
    decoded = await decode(ctx, await audio.arrayBuffer());
  } catch (e) {
    throw new Error(`This phone could not read the recording (${audio.type || 'unknown type'}): ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    void ctx.close();
  }
  try {
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
    const src = offline.createBufferSource();
    src.buffer = decoded; // more than one channel is mixed down to mono by the 1-channel context
    src.connect(offline.destination);
    src.start();
    return (await offline.startRendering()).getChannelData(0);
  } catch {
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
    return mixAndResample(channels, decoded.sampleRate, rate);
  }
}

/** Transcribe one voice note. The first call downloads the model. */
export async function transcribe(audio: Blob, model: string): Promise<string> {
  return transcribeSamples(await toWhisperSamples(audio), model);
}

/** Transcribe 16 kHz mono samples (from toWhisperSamples). The samples' buffer is handed to the worker. */
export function transcribeSamples(samples: Float32Array, model: string): Promise<string> {
  const id = crypto.randomUUID();
  const w = getWorker();
  return new Promise<string>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.postMessage({ type: 'transcribe', id, model, samples } satisfies WorkerRequest, [samples.buffer]);
  });
}
