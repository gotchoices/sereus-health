import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  kit: {
    // A static build: no server. The app is a peer on the user's own cadre, so there is nothing
    // for a server to do, and a folder of files is what self-hosting and `publish.sh` both need.
    // `fallback` makes every address load the app, which then routes in the browser.
    adapter: adapter({ fallback: 'index.html' }),
    typescript: {
      // The core imports its two peers for types, and is checked from its real path, where neither
      // is installed. Point the type checker at this app's copies — the bundler does the same with
      // `resolve.dedupe` (vite.config.ts). Exact names only, so `@serfab/cadre-core/edge-node`
      // still resolves through the package's own exports. Paths are relative to .svelte-kit/.
      config: (tsconfig) => {
        tsconfig.compilerOptions.paths = {
          ...tsconfig.compilerOptions.paths,
          '@quereus/quereus': ['../node_modules/@quereus/quereus'],
          '@serfab/cadre-core': ['../node_modules/@serfab/cadre-core'],
        };
        return tsconfig;
      },
    },
  },
};

export default config;
