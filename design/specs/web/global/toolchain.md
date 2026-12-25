# Toolchain Spec

language: ts
packageManager: npm
framework: sveltekit
adapter: static

notes:
- **Static, not auto** (2026-12-25): the app is a peer on the user's own cadre and needs no server.
  A folder of files is what both self-hosting (clone or `npm install`, then serve `build/`) and
  `publish.sh` to `sereus.org` need. Every address falls back to `index.html` and routes in the
  browser.
- **npm**, because self-hosters are told "npm install". The phone app uses yarn; the stack pins
  live in `overrides` here and `resolutions` there, and must agree (`apps/mobile/use-stack.sh`).
- **SvelteKit 2 / Vite 6 / vite-plugin-svelte 5**: bonum's majors, the toolchain proven with
  cadre-core in a browser, with the plugin raised from 4 to 5 so it matches Vite 6.
- `@serfab/health-core` is consumed as source through a `file:` dependency; its two type-only peers
  resolve from this app (`svelte.config.js` → `kit.alias`).
