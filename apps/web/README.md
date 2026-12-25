# Sereus Health — web

Health's record in a browser: the same `@serfab/health-core` as the phone app, with the browser as a
machine of its own (a cadron) running cadre-core's edge node over IndexedDB. Plan and progress:
`design/specs/web/STATUS.md`.

## Run

```bash
yarn install
yarn dev          # this browser's own record (the live backend)
yarn dev:mock     # the design fixtures, no node; ?variant=happy|empty|error
yarn check        # svelte-check
yarn test         # vitest
yarn build        # a static site in build/, every address falling back to index.html
```

On first load a browser has no record and shows **Join**: start a new record here, or (later) join one
held elsewhere. Starting one makes this browser the first and only machine of a new cadre.

## Where the record is kept

In this site's IndexedDB, one database per storage scope, all named `health-…`:

| Database | Holds |
|---|---|
| `health-node-local` | identity and owner key, the saved start, the save queue's journal |
| `health-control-<party>` | the cadre's control database |
| `health-<strand id>` | the health record itself |

Clearing the site's data erases the record from this browser, and with no other machine in the cadre,
erases it entirely. Keys are readable by any script on the origin (ser/sereus/docs/platforms/browser.md
→ Limits).

## Configuration

| Variable | Meaning |
|---|---|
| `VITE_BACKEND=mock` | the fixtures instead of a record |
| `VITE_RELAY_ADDR` | comma-separated relay multiaddrs this tab reserves on (none: it dials out only) |
| `VITE_STUN_URLS` | STUN servers in place of each relay's own |
| `VITE_CATALOG_BASE_URL` | where starter catalogs are fetched; default `catalogs/` beside the app, served from `site/catalogs` |

The stack versions are pinned with the phone's: `bash ../mobile/use-stack.sh status --app web`.
