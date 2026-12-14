/**
 * Runs Whisper inside the phone's browser, off the main thread, so the screen stays responsive.
 * The model is downloaded once (then cached by the browser); audio never leaves the phone.
 */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { MODEL_PROXY, proxiedUrl } from '../shared/modelproxy';

// Every download goes through ShopTalk's own site (see shared/modelproxy.ts): no cross-site requests.
env.remoteHost = `${self.location.origin}${MODEL_PROXY}hf/`;
const wasm = env.backends.onnx.wasm as { wasmPaths?: string | { mjs?: string; wasm?: string } } | undefined;
if (wasm && wasm.wasmPaths && typeof wasm.wasmPaths === 'object') {
  const paths = wasm.wasmPaths;
  wasm.wasmPaths = { mjs: paths.mjs && proxiedUrl(paths.mjs, self.location.origin), wasm: paths.wasm && proxiedUrl(paths.wasm, self.location.origin) };
}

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

/**
 * iPhone (every browser there is Safari underneath): WebGPU is new and its model build is ~205 MB (full-precision
 * encoder), which iOS often fails to download or hold. The CPU build is ~80 MB and proven, so iPhones use that.
 */
const webkitOnly = /AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Chromium|Edg\/|Android/.test(navigator.userAgent);
let forceWasm = webkitOnly;

/** The last web address that could not be fetched, so "Load failed" can say which site was unreachable. */
let failedUrl = '';
const realFetch = env.fetch;
env.fetch = (input: string | URL, init?: unknown) =>
  realFetch(input, init).catch((e: unknown) => {
    failedUrl = String(input);
    throw e;
  });
const failedSite = () => {
  if (!failedUrl) return '';
  const u = new URL(failedUrl, location.href);
  return ` (could not reach ${u.host}${u.pathname.split('/').slice(-1)[0] ? `: ${u.pathname.split('/').pop()}` : ''})`;
};

/** The file being downloaded, so a failed download can say which one and how far it got. */
const downloading = new Map<string, number>();
const where = () => {
  const open = [...downloading].map(([f, pct]) => `${f.split('/').pop()} at ${pct}%`);
  return open.length ? ` while downloading ${open.join(', ')}` : '';
};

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
        if (!e.file) return;
        if (e.status === 'initiate') downloading.set(e.file, 0);
        if (e.status === 'done') downloading.delete(e.file);
        if (e.status !== 'progress') return;
        downloading.set(e.file, e.total ? Math.round((100 * (e.loaded ?? 0)) / e.total) : 0);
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
  const why = (e: unknown) => `${e instanceof Error ? e.message : String(e)}${where()}${failedSite()}`;
  try {
    post({ type: 'done', id: req.id, text: await attempt() });
  } catch (firstError) {
    const first = why(firstError);
    downloading.clear();
    failedUrl = '';
    // One more try: on the GPU path it switches to the CPU build (phone GPUs can fail where it works); on the
    // CPU path it just retries, and files that finished downloading come from the browser cache this time.
    const wasGpu = !forceWasm;
    forceWasm = true;
    asr = null;
    try {
      post({ type: 'done', id: req.id, text: await attempt() });
    } catch (e) {
      post({ type: 'error', id: req.id, message: `${why(e)} (${wasGpu ? 'GPU try' : 'first try'}: ${first})` });
    }
  }
});
