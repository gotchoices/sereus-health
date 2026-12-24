import { defineConfig } from 'vitest/config';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The core has no node_modules of its own beyond its test tooling: it resolves the stack from the
 * app's copy, so there is exactly one version of Quereus in play and a test can never pass against
 * a different one than the phone runs. The same mapping exists in `tsconfig.json` for tsc, which
 * does not read this file.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const APP_MODULES = resolve(HERE, '../../apps/mobile/node_modules');

export default defineConfig({
  resolve: {
    alias: {
      '@quereus/quereus': resolve(APP_MODULES, '@quereus/quereus'),
      '@serfab/cadre-core': resolve(APP_MODULES, '@serfab/cadre-core'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
