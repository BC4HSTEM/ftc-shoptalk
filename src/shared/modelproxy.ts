/**
 * Speech-model downloads go through ShopTalk's own site (/api/models/...), not straight to Hugging Face and
 * jsDelivr. Phones then talk only to ShopTalk: no cross-site requests for iPhone privacy features or content
 * blockers to refuse, and those sites never see students' phones. Only the files voice-to-text needs are
 * passed through, so this is not an open relay.
 */
export const MODEL_PROXY = '/api/models/';

const RULES: { prefix: string; upstream: string; allow: RegExp }[] = [
  // Whisper ONNX builds: config, tokenizer and onnx/*.onnx files.
  { prefix: 'hf/', upstream: 'https://huggingface.co/', allow: /^onnx-community\/whisper-[\w.-]+\/resolve\/[\w.-]+\/(?:onnx\/)?[\w.-]+$/ },
  // The ONNX runtime's WebAssembly engine.
  { prefix: 'npm/', upstream: 'https://cdn.jsdelivr.net/npm/', allow: /^onnxruntime-web@[\w.-]+\/dist\/ort-wasm[\w.-]*\.(?:wasm|mjs)$/ },
];

/** "hf/onnx-community/whisper-base.en/resolve/main/config.json" → the upstream address, or null if not allowed. */
export function upstreamFor(rest: string): string | null {
  if (rest.includes('..')) return null;
  for (const r of RULES) {
    if (rest.startsWith(r.prefix)) {
      const path = rest.slice(r.prefix.length);
      return r.allow.test(path) ? r.upstream + path : null;
    }
  }
  return null;
}

/** The reverse, used by the phone: an upstream address → the same file through ShopTalk. */
export function proxiedUrl(upstream: string, origin: string): string {
  for (const r of RULES) if (upstream.startsWith(r.upstream)) return `${origin}${MODEL_PROXY}${r.prefix}${upstream.slice(r.upstream.length)}`;
  return upstream;
}
