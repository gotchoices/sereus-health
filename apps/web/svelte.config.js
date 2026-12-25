import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';

const MODULES = fileURLToPath(new URL('./node_modules', import.meta.url));

/** @type {import('@sveltejs/kit').Config} */
const config = {
  preprocess: vitePreprocess(),
  kit: {
    // A static build: no server. The app is a peer on the user's own cadre, so there is nothing
    // for a server to do, and a folder of files is what self-hosting and `publish.sh` both need.
    // `fallback` makes every address load the app, which then routes in the browser.
    adapter: adapter({ fallback: 'index.html' }),
    alias: {
      // The core imports these two for types only, and resolves them from whichever app it is
      // built into (the phone's tsconfig and vitest do the same). Pointing them here keeps one copy
      // of each in this app, at the versions in package.json.
      '@quereus/quereus': `${MODULES}/@quereus/quereus`,
      '@serfab/cadre-core': `${MODULES}/@serfab/cadre-core`,
    },
  },
};

export default config;
