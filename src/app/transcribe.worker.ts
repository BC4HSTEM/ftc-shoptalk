/**
 * Runs Whisper inside the phone's browser, off the main thread, so the screen stays responsive.
 * The model is downloaded once (then cached by the browser); audio never leaves the phone.
 */
import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

export type WorkerRequest = { type: 'transcribe'; id: string; model: string; samples: Float32Array };
export type WorkerReply =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; device: string }
  | { type: 'done'; id: string; text: string }
  | { type: 'error'; id: string; message: string };

let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
let loadedModel = '';
const post = (m: WorkerReply) => (self as unknown as Worker).postMessage(m);

/** "whisper-base.en" → the ONNX build on Hugging Face. A full "org/name" id is used as given. */
const repoFor = (model: string) => (model.includes('/') ? model : `onnx-community/${model}`);

async function hasWebGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return Boolean(gpu && (await gpu.requestAdapter()));
  } catch {
    return false;
  }
}

let forceWasm = false;

function load(model: string) {
  if (asr && loadedModel === model) return asr;
  loadedModel = model;
  const files = new Map<string, { loaded: number; total: number }>();
  asr = (async () => {
    const webgpu = !forceWasm && (await hasWebGpu());
    const device = webgpu ? 'webgpu' : 'wasm';
    // Small quantized decoder; the encoder stays full precision on the GPU for accuracy.
    const dtype = webgpu ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8';
    const p = (await pipeline('automatic-speech-recognition', repoFor(model), {
      device,
      dtype: dtype as never,
      progress_callback: (e: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (e.status !== 'progress' || !e.file) return;
        files.set(e.file, { loaded: e.loaded ?? 0, total: e.total ?? 0 });
        let loaded = 0;
        let total = 0;
        for (const f of files.values()) {
          loaded += f.loaded;
          total += f.total;
        }
        post({ type: 'progress', loaded, total });
      },
    })) as AutomaticSpeechRecognitionPipeline;
    post({ type: 'ready', device });
    return p;
  })();
  asr.catch(() => (asr = null)); // let the next request try again (e.g. after the connection returns)
  return asr;
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (req.type !== 'transcribe') return;
  // Long notes are cut into 30-second windows that overlap, then joined.
  const attempt = async () => {
    const run = await load(req.model);
    const out = await run(req.samples, { chunk_length_s: 30, stride_length_s: 5 });
    return (Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text).trim();
  };
  try {
    post({ type: 'done', id: req.id, text: await attempt() });
  } catch (first) {
    // Phone GPUs (WebGPU is new on iPhone) can fail where the plain CPU build works: try that once.
    if (!forceWasm) {
      forceWasm = true;
      asr = null;
      try {
        post({ type: 'done', id: req.id, text: await attempt() });
        return;
      } catch (e) {
        post({ type: 'error', id: req.id, message: `${e instanceof Error ? e.message : String(e)} (GPU try: ${first instanceof Error ? first.message : String(first)})` });
        return;
      }
    }
    post({ type: 'error', id: req.id, message: first instanceof Error ? first.message : String(first) });
  }
});
