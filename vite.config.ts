import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Speech-to-text: Transformers.js loads ONNX Runtime's WebAssembly from jsDelivr when it runs (pinned to the
 * installed version), the same way the Whisper model comes from Hugging Face. Vite would otherwise copy an
 * unused 27 MB .wasm into dist/, over Cloudflare's 25 MiB limit for one file. Audio still never leaves the phone.
 */
const dropOnnxWasm = (): Plugin => ({
  name: 'drop-onnx-wasm',
  generateBundle(_options, bundle) {
    for (const name of Object.keys(bundle)) if (/ort-wasm.*\.wasm$/.test(name)) delete bundle[name];
  },
});

// Vite builds the phone app into dist/. Wrangler serves dist/ and the API from one Worker.
// During development, Vite (port 5173) forwards /api calls to `wrangler dev` (port 8787).
export default defineConfig({
  plugins: [react()],
  worker: { format: 'es', plugins: () => [dropOnnxWasm()] },
  build: { outDir: 'dist' },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
