import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import type { Plugin, Connect } from 'vite';
import { fileURLToPath } from 'node:url';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

// The published starter catalogs, served beside the app at `catalogs/` (src/lib/data/catalogImport.ts
// says why: sereus.org sends no CORS header, so a browser can fetch them only from its own origin).
const CATALOGS = fileURLToPath(new URL('../../site/catalogs', import.meta.url));

function starterCatalogs(): Plugin {
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    const match = /^\/catalogs\/([\w.-]+)$/.exec((req.url ?? '').split('?')[0]);
    if (!match) return next();
    try {
      const body = readFileSync(join(CATALOGS, match[1]));
      res.setHeader('Content-Type', match[1].endsWith('.json') ? 'application/json' : 'text/yaml; charset=utf-8');
      res.end(body);
    } catch {
      next();
    }
  };
  return {
    name: 'health-starter-catalogs',
    configureServer: (server) => void server.middlewares.use(serve),
    configurePreviewServer: (server) => void server.middlewares.use(serve),
    generateBundle() {
      // The client build only: its output is what the static adapter publishes.
      if (this.environment?.config.consumer === 'server') return;
      for (const name of readdirSync(CATALOGS)) {
        if (!/\.(json|ya?ml)$/.test(name)) continue;
        this.emitFile({ type: 'asset', fileName: `catalogs/${name}`, source: readFileSync(join(CATALOGS, name)) });
      }
    },
  };
}

export default defineConfig({
  plugins: [sveltekit(), starterCatalogs()],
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
