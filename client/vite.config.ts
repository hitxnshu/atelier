import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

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
      '/api': 'http://localhost:4000',
      '/collab': { target: 'ws://localhost:4000', ws: true },
    },
  },
});
