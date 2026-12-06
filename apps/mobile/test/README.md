# Tests for the mobile app

| Folder | What | Runs on |
|---|---|---|
| `unit/` | Jest unit tests (`yarn test`). Tests next to the code they cover (`src/**/__tests__`) run too. | Node |
| `device/` | Scripts that drive health on a phone over USB: test APKs (`build-apk.sh`), local cadre test nodes (`node.sh`), guarded taps by text (`ui.sh`, sourced), guarded screen timing (`screens.sh`). | a phone + this Mac |
| `perf/` | Device timing and profiling: `[perf]` log summaries, CPU profiles over CDP, per-module attribution. | a phone (`HEALTH_PERF=1` build) |

Tests of the Sereus stack itself under health's schema, which import no app code, live outside the
app in [`test/stack/`](../../../test/stack/) at the repository root. It has its own `package.json`
and dependency tree, kept away from Metro's.

## Device scripts

**Test phones get debug-key APKs only.** `device/build-apk.sh` builds a release APK signed with
`android/app/debug.keystore` (the same key debug builds use), checks the signature, and copies it to
`android/app/build/outputs/apk/device-test/health-device-test.apk`; `build-apk.sh install` installs
that copy on `$DEVICE`. The owner's own key signs only published builds, from the owner's shell.
An APK signed with the other key cannot replace an installed one without uninstalling, which wipes
the phone's data.

Typical cadre-node session with a phone on USB (see `node.sh` for details):

```
cd test/stack && npm install                 # once: the cadre-cli the nodes run
apps/mobile/test/device/node.sh up 1         # start node 1
apps/mobile/test/device/node.sh reverse 1    # forward its ports to the phone
adb shell am start -a android.intent.action.VIEW -d "'$(apps/mobile/test/device/node.sh claim 1)'" org.sereus.health
```

Approve the prompt in health. Wait about a minute before trusting "synced": right after a claim the
phone's strand takes ~60 s to connect, and saves meanwhile are committed on the phone alone
(sereus#56). Run `node.sh reverse 1` again after restarting the node.

Node state lives in `test/stack/.nodes/` (git-ignored). Delete a node's folder to start it fresh;
the phone's cadre still lists it until removed there.
