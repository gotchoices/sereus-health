import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

// health/ — the core lives in packages/health-core, its mock fixtures in mock/data and the schema in
// design/specs/domain, all outside this app's folder, and the dev server only serves files it is allowed to.
const HEALTH_ROOT = fileURLToPath(new URL('../..', import.meta.url));

// Node built-ins that libp2p's dependencies import and a tab never runs (ser/sereus/docs/platforms/
// browser.md → Bundling). `crypto` is deliberately not aliased: a browser bundle that reaches for
// node:crypto is a defect to find, not to hide behind a shim.
const empty = fileURLToPath(new URL('./src/lib/shims/empty.ts', import.meta.url));

// @serfab/health-core is linked, so the bundler resolves its imports from its real path, where it
// would find no copy of the stack, or a second one. Its peers resolve to this app's copy instead, as
// bonum does (ser/bonum/apps/web/vite.config.ts); two cadre-cores or two Quereus engines in one page
// would not recognise each other's objects.
const corePeers = Object.keys(
  JSON.parse(readFileSync(new URL('../../packages/health-core/package.json', import.meta.url), 'utf8')).peerDependencies ?? {},
);

export default defineConfig({
  plugins: [sveltekit()],
  resolve: {
    alias: {
      'node:os': empty,
      'node:net': empty,
      'node:tls': empty,
      os: empty,
      net: empty,
      tls: empty,
      'node:stream': 'readable-stream',
      stream: 'readable-stream',
      'node:buffer': 'buffer',
      buffer: 'buffer',
    },
    dedupe: corePeers,
  },
  define: { global: 'globalThis' },
  optimizeDeps: { include: ['buffer'] },
  server: { fs: { allow: [HEALTH_ROOT] } },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
