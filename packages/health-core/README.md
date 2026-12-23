# @serfab/health-core

Sereus Health's platform-agnostic core: everything every target shares, with nothing in it that
needs a phone.

**No React, no React Native, no DOM.** `lib` is `ES2021` and `types` is empty, so a stray
`react-native` or `window` import is a type error rather than something discovered on a device.
That constraint is the whole point — it is what lets this code run under Node, and therefore be
tested in milliseconds instead of by driving an emulator.

Consumed from source, as `packages/ai-models` is: no build step, no workspace, just a `main` that
points at `.ts`. The app wires it in `apps/mobile/tsconfig.json` (paths) and
`apps/mobile/metro.config.js` (`extraNodeModules`).

## What belongs here

The data model, the database layer, import/export, and the rules in `design/specs/domain/`.

## What does not

Anything that needs a platform: screens and components, file pickers, share sheets, secure storage,
the phone node's wiring. Where the core genuinely needs one of those, it takes a **port** — a small
interface the app implements — rather than importing the platform itself.

## Two tsconfigs, on purpose

`tsconfig.json` is the shipped core: `lib: ES2021`, `types: []`, and `src/testing` plus every
`*.test.ts` excluded. `tsconfig.test.json` extends it and turns Node back on for those files alone.
So `node:fs` is available to the test harness and a type error anywhere else — which is the
distinction that matters, since the harness must never reach a phone bundle. `npm run typecheck`
runs both.

## Tests

```
cd packages/health-core && npm test
```

`src/testing/memoryDatabase.ts` opens an in-memory Quereus carrying the canonical schema from
`design/specs/domain/schema.qsql`, so query modules can be exercised for real. It is NOT the strand:
no Optimystic, no cohort, no blobs, so it tests what the SQL does and not what replication does.

These are the tests that could not exist while this code lived inside the React Native app.

## Wiring a new local package: three resolvers, not one

Metro, TypeScript and Jest each resolve modules their own way and none of them reads the others'
configuration. A package added here has to be named in all three or it fails in whichever one was
missed — and the failure looks different each time:

| | file | symptom when missed |
|---|---|---|
| Metro | `apps/mobile/metro.config.js` (`extraNodeModules`) | red box on the device: `Unable to resolve module` |
| TypeScript | `apps/mobile/tsconfig.json` (`paths`) | `TS2307: Cannot find module` |
| Jest | `apps/mobile/jest.config.js` (`moduleNameMapper`) | `Cannot find module … from` in a test |

**Metro caches its configuration at start-up.** A running packager will not pick up a new
`extraNodeModules` entry; restart it (`--reset-cache`) or the device keeps failing to resolve a
package the offline `react-native bundle` resolves perfectly well.
