import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Where the API runs in dev: one local server by default, or nginx in front of two instances
// (VITE_API_TARGET=http://localhost:8080, see scripts/scale-local.mjs).
const api = process.env.VITE_API_TARGET ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Use shared's TypeScript source directly, so edits hot-reload.
    alias: { '@atelier/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)) },
  },
  // In dev the API looks same-origin, exactly as Vercel's rewrite makes it in production.
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': api,
      '/collab': { target: api.replace(/^http/, 'ws'), ws: true },
    },
  },
});
