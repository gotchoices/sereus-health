# Toolchain Spec

language: ts
packageManager: yarn
framework: sveltekit
adapter: static

notes:
- **Static, not auto** (2026-12-25): the app is a peer on the user's own cadre and needs no server.
  A folder of files is what both self-hosting (clone or `yarn install`, then serve `build/`) and
  `publish.sh` to `sereus.org` need. Every address falls back to `index.html` and routes in the
  browser.
- **yarn 4, node-modules linker** (2026-12-25), as the phone app: one tool across the repo, and the
  stack pins live in `resolutions` in both apps, rewritten together by `apps/mobile/use-stack.sh
  --app web` (its local mode portals ser's checkouts, which npm cannot). The app keeps its own
  empty-at-first `yarn.lock` so yarn does not take `ser/` for its project.
- **SvelteKit 2 / Vite 6 / vite-plugin-svelte 5**: bonum's majors, the toolchain proven with
  cadre-core in a browser, with the plugin raised from 4 to 5 so it matches Vite 6.
- `@serfab/health-core` is consumed as source through a `link:` dependency; its two type-only peers
  resolve from this app (`svelte.config.js` → `kit.alias`).
