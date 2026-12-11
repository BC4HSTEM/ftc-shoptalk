import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite builds the phone app into dist/. Wrangler serves dist/ and the API from one Worker.
// During development, Vite (port 5173) forwards /api calls to `wrangler dev` (port 8787).
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist' },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
