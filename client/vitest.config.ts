import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Unit tests for client logic that needs no server: streaming, inserting AI text, anchors.
export default defineConfig({
  resolve: {
    alias: { '@atelier/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)) },
  },
  test: { environment: 'jsdom', include: ['src/**/*.test.ts'], setupFiles: ['src/test-setup.ts'] },
});
