# Adopting the Sereus kits

Health exists to exercise and demonstrate Sereus. Where a Sereus package provides something health
does itself, health moves onto the package; where the package falls short, the gap is reported
upstream (with a repro) and fixed there, not worked around here.

This plan moves health from its hand-built node service onto:

- **`@serfab/cadre-rn/phone-node`** (`createPhoneNode`): identity and owner key in the platform
  secure store, node-local records, LevelDB storage per scope, owner genesis, saved starts,
  offline mode, removal from the cadre, joining another cadre.
- **`@serfab/cadre-client`** (`createCadreClient(edgeNodeHost(phone))`): the cadre screen's model
  (cadrons, claim, connect, seed, removal, owner key backup, relays, reachability), invitation
  bootstrap and readiness, the node-code inbox, and the background runner.

References: `ser/sereus/packages/reference-app-rn` (the kit's worked example), `ser/chat`
(`apps/mobile/src/host/`, on the phone node since 2026-11), and each package's README and
ADOPTING.md.

## What changes for an installed phone

Health's identity today is a libp2p key in its own LevelDB (`optimystic-control`), and its owner
key is derived from that identity. The phone node keeps the identity and a separate owner key in
the secure store. A phone moving to this build therefore starts a **new cadre**: export a backup
first (Settings → Backup & Restore), clear the app's data, and restore into the new cadre. The
build detects an old install (a party id in AsyncStorage and no saved start) and says so, as it
already does for a pre-closed-strand install. Test phones and test nodes are re-founded.

## Milestones

Each milestone ends type-checked, with unit tests passing, checked on a phone (an S7 unless the
step measures performance), and committed.

### M1. The phone node

`CadreService` becomes a thin layer over `createPhoneNode`, keeping the interface the data layer
calls (`ensureStarted`, `getHealthDatabase`, `commitDurability`, the offline queue and its events),
as chat did.

- Platform: `react-native-keychain` as the secure store (chat's adapter), rn-leveldb, WebSockets +
  circuit relay + WebRTC with `webrtcListenAddrs`, native Noise, `storageAllotmentBytes`, storage
  names for health, `dataVersion`. `configure`: health's strand filter, unsigned schema (until the
  sApp is signed), `nodeClass: 'device'`.
- Party id: minted once by the app, then carried by the saved start (`loadSavedStart`).
- The health strand: founded closed on first start, its member key in the kit's node-local
  records; opened with `attachStrandWhenWritable`. Offline mode through the kit
  (`strandOfflineMode`, `setStrandOfflineMode`).
- Removed: the hand-built identity, owner-key derivation, node-local store wiring, storage
  provider and per-scope database cache, and the `@sereus/bootstrapNodes` list (the kit keeps the
  machines it enrolled).
- Old-install detection and message.
- Check: fresh cadre on the S7, claim two test nodes, saves sync (cohort 3), relaunch keeps the
  party and data, offline saves drain.

### M2. cadre-client for the cadre screen

- `createCadreClient(edgeNodeHost(phone, { ownerKeyStore, preferences }))`, once.
- Sereus Connections on the client's stores (`cadreStore`, `reachabilityStore`) through
  `useSyncExternalStore`: cadrons with status dots and names, claim after `inspectNodeCode`
  approval, `connectNode`, `createSeed`, `planRemoval` → `removeMachine`, owner key backup,
  relays, reachability.
- The package's `nodeCodeInbox` and `nodeCodeFromUrl` replace health's own; error kinds go into
  health's string catalog.
- Removed: `sereusConnections.ts`'s control reads, health's node-code parsing and inbox, and the
  time limits W2/W5 (the client bounds its own calls).
- Spec: `screens/sereus-connections.md` follows the package's behaviour (latest code wins in the
  inbox; status dots "connected" / "seen recently").
- Check on the S7: claim by code and by link, connect by address, remove a node and confirm the
  closed strand is re-keyed (the remaining node keeps syncing; the removed one is refused), owner
  key export, a lone phone fails in bounded time.

### M3. Lifecycle

`createBackgroundRunner({ ...phoneNodeLifecycle(phone), appState: AppState })`: hibernate in the
background, resume (and restart if killed) on return. Show `resuming` / `degraded` where sync
status is shown. Check: background, foreground, and an OS kill on the S7.

### M4. Cadre membership

- Removed from the cadre (`status.state === 'removed'`): say so, and offer the way back.
- Owner keys: list, export / import, owner grants (create, withdraw, redeem), as the reference
  app's owner-keys section.
- Joining another cadre (`joinCadre` with an owner grant, moving health's strand), and the
  app-to-app join request by link (`@serfab/cadre-client/app-link`) with chat as the other app.

### M5. Invitations and sharing

Health's guest invitation goes through `client.invitable()`, `withBootstrap`, readiness and
`describe`. This lands with the professional-sharing design (a closed strand per sharing
relationship; see `domain/cadre.md`), not before it.

### Later, evaluated when reached

The notifier (`@serfab/cadre-notifier`, push wake), provider rentals (`/provider`), and
party-private extension tables.

## Upstream

Anything a milestone finds missing or wrong in a package is filed against gotchoices/sereus with a
repro (`test/stack/repros/` when it reproduces in Node), and noted in STATUS.md with the issue.
