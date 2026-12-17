# SereusConnections Screen Spec

## Purpose

View and manage the user's Sereus network: their cadre (this device and its nodes), its owner
keys, whether anybody can reach this device, and strand guests.

See `domain/cadre.md` for concepts. The screen's model is `@serfab/cadre-client`
(`src/cadre/client.ts`, over the phone node); its ADOPTING.md is the reference for the rules
below.

## Layout

- Header: "Sereus Connections", with a small spinner while a list re-reads in the background
- Sections: Network ID, Sync, Reachability, My Keys, My Nodes, Strand Guests

### Network ID

Party ID with tap-to-copy. Show as much as fits on a single line.

### Sync

The detail behind the app-wide sync status line (`global/async-activity.md` → Sync status):
how many changes are on this device only, the oldest one's time, and any changes not
saved. "All changes synced" when nothing is waiting; with no cadre nodes, a single line
that data is only on this device, with the add-node action beside it.

### Reachability

One line on whether anybody can answer an invitation from this device (`reachabilityStore`):
"Reachable through a relay", "Reachable through one of your nodes" (an always-on node with a public
address), "Connecting to the relay…" while a chosen relay is still reserving, or "Not reachable from
outside" with what to add. A relay that could not be applied says so.

- **(+)** adds a relay (its multiaddr, ending in `/p2p/<peerId>`); each relay is listed with a
  trash to remove it. Changing relays rebuilds the node behind the screen (`relays.set` returns at
  once); the health strand re-attaches on the rebuilt node by itself.

### My Keys

The cadre's owner keys (the phone node's `listOwnerKeys`): each with its label (the founding key is
"phone"), whether it is on this device or another, "Not verified" when this device does not trust it,
and its fingerprint (tap to copy the full key).

- The key held on this device has a **backup** action: an optional name and passphrase, then the
  export (the kit's `exportOwnerKey`, importable again) shown once with a warning. Never logged.
- A key on another device has a **remove** action: `planOwnerKeyRemoval` first (refusals explained;
  the devices and keys it added are kept, re-added under this device's key; grants it made stop),
  then `removeOwner`.
- **(+)** opens: make an owner grant (one use, 24 h: for another app or device to join this cadre as
  an owner and bring its data), make a backup grant (no expiry), import an owner key (with its
  passphrase if locked), redeem an owner grant (this device becomes an owner of its own cadre).
- **Owner grants** still usable are listed under the keys: name, expiry, uses left, and withdraw.

### Other cadres

**Join another cadre** — all Sereus apps can share one cadre and its nodes. Paste an owner grant made
in the app (or server) that holds the cadre: health joins it as an owner, its health strand moves in
(same id), and its old cadre is removed from the phone. The steps show as they run (joining — with
Cancel while it waits for the cadre —, moving, removing the old cadre, done). If the move is not
finished it says so with Try again; if the old cadre holds something the joined one does not, it asks
before deleting; if the old cadre has other machines it is kept. A machine invitation is refused with
words saying an owner grant is needed (health always has its strand to bring). Two health devices that
each founded a cadre keep two health strands after one joins the other; they are not merged.

### Removed

When an owner removes this device (`status: removed`), the kit stops the node and deletes the cadre's
data here. An alert says so from any screen; Sereus Connections shows it in place of the cadre with
**Return to this app's own cadre** (when it joined from one) or **Start a new cadre**. Nothing starts
again until the person chooses.

### My Nodes

This device first, then its cadrons (`cadreStore`):

- Icon: a server for a machine that says it stays on (`alwaysOn`), else a phone.
- Title: "This device"; else the person's name for it, else its host name (`suggestedName`), else
  its short peer id. A claimed node is named after its host right away.
- A presence dot and word (`cadronPresence`): **Connected** (green), **Seen recently** (amber; not
  "running": it stays recent for a while after the machine stops), **Not seen lately**, **Not seen
  yet**. A cadron this device does not trust shows **Not verified** in red instead.
- "Always on" for such machines; short peer id (tap to copy the full id); trash (not on This device).
- **(+)** opens Add Node (below); it is disabled until this device is an enrolled owner.

### Strand Guests

- **(+)** invites a guest (health professional). **Invitations are one-directional** —
  health mints and shares them; it never redeems an inbound invitation. Before minting, the
  client says whether anybody could answer it (`invitable()`); if not, the screen says to add a
  relay or a reachable node first.
- Guests are not listed yet (sharing strands, `sereus-adoption.md` M5).

## Add Node

Three ways in, in order of preference:

1. **Node code (claim)** — a node started with `CADRE_CLAIM_SECRET` shows a code
   `sereus-join:1.…` (QR, link or text; cadre-host shows it as a QR). It carries the node's
   peer ID, addresses and one-time claim secret. The code arrives by:
   - **Scan node code** — in-app camera (`src/cadre/NodeCodeScanner.tsx`);
   - **Paste** — the Add Node box accepts a code or an address; its button reads "Add node" for a
     code, "Connect" for an address;
   - **Link** — the system camera or a tapped `sereus-join:` link (Android; see
     `global/deep-links.md`) opens the app on this screen. The code waits in the client's
     node-code inbox (`src/cadre/nodeCodes.ts`) until the screen can prompt.

   Every path shows an **approval prompt** first (`inspectNodeCode`): your cadre (Network ID), owner
   fingerprint (the node prints the same once it joins), the node (host and short peer ID), and
   reach ("from anywhere" vs "home Wi-Fi only"). A link can be sent by anyone, so nothing is claimed
   without this approval. On approve, `claimNode`; a failure is worded by its kind and reason
   (unreachable — with home-network vs anywhere advice; refused — already claimed / wrong code /
   rate-limited / couldn't save; a claim already running; other) and offers **Try again** when the
   client says the same code can still work. The progress line notes slow addresses after 20 s (a
   claim to an unreachable node takes up to ~2 min, and the claim then waits for the node to take
   the cadre's control database). **The newest code wins**: one arriving while a prompt is open
   replaces it; one arriving during a claim waits until the claim has finished.
2. **Address (connect)** — a node started with `--listen-for-seeds --pin-owner-key <key>` is added
   by its multiaddr (`connectNode`): authorized, then its seed delivered, or shown to deliver another
   way. **Show this device's owner key** gives the public key for `--pin-owner-key`.
3. **Add Cloud/Drone (seed)** — `createSeed` mints a seed shown in a copyable modal, for a node whose
   address isn't known yet (`cadre start --seed`). It authorizes nothing: add the node by address or
   code once it exists.

## Generated secrets

Node seeds, guest invitations and the owner key backup are shown in a modal with **Copy** +
**Close**; all are sensitive — share a seed or invitation only over a trusted channel, and the owner
key with no one.

## Remove

- **Node** (trash; not on This device): `planRemoval` first, and the confirmation says what the
  removal also does: invitations it could come back with are closed, and the health data gets a new
  key it cannot read. Then `removeMachine`, the complete removal. If the new key is finished later by
  another node, the result says so. A refusal (not an owner / itself) is explained. A node that is
  reachable learns it was removed and stops itself (cadre-cli keeps a `removed.<party>.json`
  marker); one that is offline keeps its copy of the data until reset on its machine.

## Loading

The stores read when the screen opens and re-read on the client's change events (a node starting or
stopping, a cadron connecting or dropping, preferences) and on a backstop poll. The client bounds each
control read (6 s), so a solo or reconnecting cadre never hangs the screen. The first read shows
Loading; later reads keep the last list on screen (header spinner) and keep it if a refresh fails.
