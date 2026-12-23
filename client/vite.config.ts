import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Where the API runs in dev: one local server by default, or nginx in front of two instances
// (VITE_API_TARGET=http://localhost:8080, see scripts/scale-local.mjs).
const api = process.env.VITE_API_TARGET ?? 'http://localhost:4000';

// WHY preload: the fonts are only found once the CSS is parsed, so headings first paint in a
// fallback face and then shift. Preloading the Latin files the page always uses avoids that.
const PRELOADED_FONTS = [
  'fraunces-latin-wght-normal',
  'geist-latin-wght-normal',
  'geist-mono-latin-wght-normal',
];

function preloadFonts(): Plugin {
  return {
    name: 'atelier-preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {}).filter(
          (file) => file.endsWith('.woff2') && PRELOADED_FONTS.some((f) => file.includes(`${f}-`)),
        );
        return files.map((file) => ({
          tag: 'link',
          attrs: {
            rel: 'preload',
            href: `/${file}`,
            as: 'font',
            type: 'font/woff2',
            crossorigin: '',
          },
          injectTo: 'head' as const,
        }));
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadFonts()],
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
