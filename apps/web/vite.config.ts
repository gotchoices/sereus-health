import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// health/ — the core lives in packages/health-core and its mock fixtures in mock/data, both outside
// this app's folder, and the dev server only serves files it is allowed to.
const HEALTH_ROOT = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  plugins: [sveltekit()],
  server: { fs: { allow: [HEALTH_ROOT] } },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
