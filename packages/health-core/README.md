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

## Tests

```
cd packages/health-core && npx vitest run
```

These are the tests that could not exist while this code lived inside the React Native app.
