# What we have learned about the Sereus stack

Facts about how the stack behaves that health's decisions rest on, each with where it was found so it
can be checked again rather than researched again. Health's first job is to test Sereus; this file is
where that testing is remembered.

**Read this before asserting stack behaviour.** Twice in December 2026 a conclusion was drawn from a
`package.json` or a doc paragraph and turned out wrong once the source or a device was consulted (see
§1 and §2). Each entry below says how it was established: *source* (read in a checkout), *doc* (read in
Sereus's own docs), or *device* (observed running).

**Versions.** Health runs `@serfab/cadre-core`, `cadre-rn` and `cadre-client` **3.0.2**,
`@optimystic/*` 1.35.0, `@quereus/quereus` 6.4.0 and `@optimystic/rn-leveldb` 3.12.0 (upgraded
2026-12-24, §9). Most entries were first established on 2.5.0 against checkouts `ser/sereus`
`efd60090` and `ser/bonum` `38006fc`; every API named below was rechecked present in 3.0.2. The
entries most likely to move with a future upgrade are §3 and §6.

Paths are relative to `ser/` unless they start with `apps/` or `design/` (health's own).

---

## 1. A strand records a new App schema version before applying it

*Doc + device.* Raising `SAppConfig.schemaVersion` writes `Strand.AppSchemaVersion` first, then applies
the schema. The apply writes the strand's catalog, which is a strand collection and needs the cohort,
offline mode or not. A refused apply leaves the database on the old schema while the version reads new.
`appSchemaState()` says which: `applied`, `waiting-for-queue` (queued offline transactions refuse it;
clears when the queue drains), `waiting-for-cohort` (members unreachable), or `failed`.
(`sereus/docs/strands/app-schema.md` → "An app schema upgrade waits for the queue or the cohort")

**A record with one member upgrades in place, immediately.** Repro on 2026-12-24, s7b: schema-1 build
on cleared data, a write committed and the queue drained, Sereus Connections showing one machine;
schema-2 build installed over it gave the same strand id, `strand records 2, apply state applied`, no
deferral, and `INSERT INTO log_entry_documents` committed. A cohort of one commits normally.

**What went wrong first.** An S7 whose record had been through cadre, join and guest testing stayed on
schema 1, and that was taken to mean "a solo phone cannot upgrade". `appSchemaState()` was never read
there. The likelier cause is that the record held members that no longer existed, which makes
`waiting-for-cohort` correct. Test devices should start from cleared data when membership matters.

*For health.* Every strand open logs `build declares N, strand records M, apply state X`, and
`strand:app-schema-deferred` logs `waitingFor` (`apps/mobile/src/services/CadreService.ts`). The
document layer reads `appSchemaState()` before touching tables added by version 2, because a record
that legitimately waits on an absent member must not throw — entry delete and clear-all did, inside
their own transactions (`packages/health-core/src/db/schemaBehind.test.ts`).

## 2. cadre-core runs in a browser

*Source.* `sereus/packages/reference-app-web` (Vite + Svelte) and `bonum/apps/web` (SvelteKit) both run
cadre-core in a browser over `@optimystic/db-p2p-storage-web` (IndexedDB), websockets and webrtc
transports, and `createEdgeNode` with an IndexedDB key store. The `@libp2p/tcp` dependency and the
`-file` subpath exports in cadre-core's `package.json` are not barriers; that inference was wrong.

**A phone and a browser tab are the same kind of node.** `@serfab/cadre-rn`'s `createPhoneNode` is
`createEdgeNode` over the secure store and rn-leveldb; the browser runs the same over IndexedDB.
(`sereus/packages/cadre-core/src/edge-node/index.ts`, header) A browser that joins a cadre is a cadron
and holds the record like the phone does.

*For health.* `packages/health-core` has no `node:` imports and Quereus has none in its dist, so the
core is browser-clean. Bonum is the closest model: an appeus project with a platform-agnostic core
(`@bonum/core`) under a SvelteKit app.

## 3. Ways a machine or a party gets in

Four distinct mechanisms. They are easy to confuse, and health's phone supports only two of them.

| Mechanism | Who makes it, who uses it | Nature | Health's phone today |
|---|---|---|---|
| **Device invitation** — `CadreNode.createCadreInvitation()`, text `sereus-invite:1.…` | The machine holding the cadre mints; the new device redeems | Open (no peer id, **single-use**) or targeted. Valid **24 hours** by default (`CADRE_INVITATION_DEFAULT_TTL_MS`) — long only next to an owner grant's 15 minutes | **No** |
| **Join request** — `sereus-join-request:1.…` | The new device shows it; the holding app mints an invitation targeted at its peer id | Unsigned (`{appName, peerId, reply?, v}`); the safety is in the targeted response. Holding app shows a peer code to compare | **No** |
| **Node claim** — `cadreClient.cadre.claimNode(code)` | The phone claims a node by its code | **Dials the node**, so the node needs a reachable address. For a cadron on a server, not a browser tab | Yes |
| **Guest invitation** — `node.createOpenInvitation(SAPP_ID, 24 h)` + `publishFormationInvite` | The owner mints; another party redeems to form with the party's strand | Open, with an expiry. Its bootstrap list names several of the party's machines, most reachable first, so an always-on machine can answer while the phone is away. cadre-core throws when no machine of the party has an address; health also requires an owner key | Yes |

Device invitation and join request need nothing dialed either way: **the text is carried by the
person, in both directions** — there is no network handoff. Targeted is the stack's default (the new
device shows a request, the person carries it to the holding app and carries the invitation back);
open is one carry. The only shortcut is a `reply` link between two apps on the same phone.
(*Doc*: `sereus/docs/cadre/apps.md` → "Handing an invitation from app to app")

**Redeeming needs a machine the new device can reach.** `createCadreInvitation` returns `reach`:
`anywhere` (another machine has a relayed, public-name or public-IP WebSocket address),
`local-network`, or `issuer-only`. A phone accepts no inbound connections, so a cadre of one phone with
no relay leaves a browser nothing to redeem at (*inferred* from those two statements in `apps.md`, not
tried).
Bonum's web app uses the device invitation (`bonum/apps/web/src/lib/data/production/cadre.ts`,
`inviteDevice()`); the reference web app shows a join request and also accepts an invitation
(`sereus/packages/reference-app-web/src/JoinCadre.svelte`). Mechanism and codec:
`sereus/packages/cadre-core/src/cadre-join-request.ts`. Guest invitation: `CadreService.createGuestInvitation`.

*For health.* Admitting a browser needs the phone to mint a device invitation. `@serfab/cadre-client`
wraps neither that nor the join request — not in 2.5, and still not in 3.0.2; it is a work in progress, and health can help extend it
rather than calling cadre-core around it.

## 4. A node that keeps none of the record

*Doc + source.* `roles.strandCohortMember: false` makes every strand node an Optimystic **client**
(`servesBlocks: false`). It reads, writes, joins and receives change notifications, but stores none of
the strand's blocks; its reads and writes go to a coordinator among the serving machines.
(`sereus/docs/cadre/node.md` → "A node that holds no strand blocks")

- **It is in no cluster.** It offers none of the storage protocols, so other machines leave it out of
  every cluster. A client that closes or sleeps never stalls anybody else's write.
- **It cannot work alone.** With no serving machine reachable it cannot open the database, and a write
  fails rather than committing locally.
- **It still leaves some trace.** It keeps small local state (blob records, clock high-water mark), its
  binding is a `StrandPeer` row marked `client`, and the control network still replicates to it.
- `strand:commit-held` never fires on a client; it hears of a removal late.

*For health.* The right node for a borrowed computer, and probably for a provider's visit: no copy of
the record, no drag on availability. Not right for a provider who should help keep the record (§5).

## 5. Membership: who reads, who writes, what removal does

*Doc.* A closed strand records membership in its own `Strand` schema beside the app's `App` schema.
`Member` is a **party** (keyed by that party's membership key); `MemberPeer` is a **machine** acting
for it; `Manager` may administer membership. Another party joins by redeeming a single-use invitation.
(`sereus/docs/strands/membership.md` → "The membership tables")

- **Every member reads everything.** The strand's read secret is held by every member party. There is
  no per-row or per-table read restriction; writing is what can be governed (§7).
- **A guest's machines can keep the record.** A member party's machines bind as `MemberPeer`s like the
  owner's own, so a provider can host the record long-term.
- **Removal revokes access, not data.** Deleting a member's rows and retiring their stamps cuts their
  machines off (deny set, closed connections — `sereus/docs/strands/admission.md` → "What removal
  does to the network"). Rows they wrote in the app's tables are untouched.
- Health's strand is `type: 'c'`, closed (`CadreService.ts`).

## 6. How many machines, and how many must be awake

*Doc.* A strand's default cluster size is 4 and its minimum 2. "A closed strand served by three machines
tolerates no silent machine at all. Its cluster shrinks to the machines that exist, and a super-majority
of three is three, so one machine refused or asleep fails every write rather than slowing it."
(`sereus/docs/strands/admission.md`; `sereus/docs/cadre/control-replication.md` → "Why a strand's
default cluster size is 4 and its minimum 2")

*For health.* One machine works (cohort of one). Three serving machines is the fragile count; a fourth
restores tolerance for one absence. Phone + desktop browser + provider's browser is three — another
reason a visiting browser should be a client (§4), and an always-on cadron should be in place before
sharing.

## 7. Restricting who may write: signed rows, checked by every member

*Source.* Optimystic checks nothing about who commits a row to an app's tables ("Nothing is checked when
a transaction commits" — `sereus/docs/strands/admission.md`). There is no ambient writer identity in
SQL. Authorship is instead **proved by the row**: the writer signs a digest of it, supplies its public
key and the signature as Quereus **mutation context**, and a `CHECK` verifies both.

    -- schematic; see chat.qsql for the real thing
    table Message ( …,
        constraint Authorized check (
            exists (select 1 from AuthorKey K where K.Key = context.Key …)
            and verify(digest(new.Id, new.Content), context.Sig, context.Key, 'ed25519')) )
      with context (Key string null, Sig string null);

Every member evaluates the schema, so a write that fails the check is invalid and honest machines
reject it, whatever software proposed it. Prevention is not claimed; invalidity is.

- **The worked example is an app schema:** `sereus/schemas/chat.qsql`. `Message` carries its author
  (`ParticipantId`), declares `with context (ParticipantKey, ParticipantSignature)`, verifies against
  keys the participant registered in the app's own `ParticipantKey` table, and is insert-only
  (`check on update, delete (false)`).
- `sereus/schemas/strand.qsql` uses the same idiom for membership, and reads authorizers from
  `committed.<table>` — the pre-transaction snapshot — so a key seated in a transaction cannot
  authorize that same transaction. Digests lead with a domain and an action tag so an approval verifies
  only for the rule it was made for.
- Quereus mutation context: `quereus/docs/sql-ddl.md` § 2.6.2. Authoring guide:
  `sereus/docs/schema-guide.md`.
- The only Optimystic table tags are `optimystic.fresh`, `optimystic.offline` and
  `optimystic.network_watch`; none expresses authorship.

*For health.* The rules are written (`design/specs/domain/logging.md` → Attribution); the schema does
not implement them. Health's case is harder than chat's because entries are editable, and child rows
(items, quantifier values, documents) are re-inserted on every edit. The open design decisions are in
`docs/STATUS.md` → Write validity.

## 8. Leaving a browser

*Source.* Nothing in the stack wipes a browser on sign-out. Bonum's `leaveThisDevice()` stops the edge
node, closes stores and deletes every IndexedDB database with the app's prefix
(`bonum/apps/web/src/lib/data/production/cadre.ts`). cadre-core's `dissolve` removes a left party's
local storage and "writes nothing to either party's control database"
(`sereus/packages/cadre-core/src/edge-node/dissolve.ts`), so the cadre keeps listing the machine until
it is removed from another one.

*For health.* Forgetting a device and removing it from the cadre are two acts, done in two places. A
client node (§4) makes the first one nearly moot, since it holds no copy of the record.

## 9. The 3.0 upgrade, on a phone

*Device*, 2026-12-24, s7a and s7b (Galaxy S7, Android 8). The 3.0 release notes say the renamed
storage binding, and opening existing data with it, had "not been run on a device". Health ran both.

**An existing record survives the upgrade intact.** 3.0.2 installed over s7a's 2.5 record (no data
cleared) opened it under the same strand id. The store needed no migration; only the documented
one-time control-database migration to schema 7 ran, visible as a slower first start (node 7.1 s,
strand 8.7 s, against 5.7 s and 7.3 s before). History, catalog, graph and reminder were all
present. A PDF attached under 2.5 opened, and a whole-record backup exported it **byte-identical
under the same content address** (`bafkreibb3n…`, SHA-256 `21db63ab…`). New entries committed on the
migrated record and the offline queue drained.

**What it costs.** Same phone (s7b), clean record each time, 2.5 baseline against 3.0.2:

| | 2.5 | 3.0.2 | |
|---|---|---|---|
| Founding a record: strand ready | 18.6, 20.0 s | 21.5, 21.5 s | ~10–15 % slower — predicted: each control-table commit now waits for the disk |
| Reopening a record: strand ready | 6.2, 6.3 s | 6.4, 6.4 s | about the same |
| One-row commit: statement / queue to drained | 152 / 124 ms | 159 / 141 ms | the same within noise |
| Blob put, 149 KB (median of 4) | 126 ms (112–144) | 177 ms (165–219) | ~50 ms slower — a per-put sync |
| Blob put, 985 KB (median of 4) | 1133 ms (1061–1230) | 822 ms (765–904) | **~27 % faster** |

The blob ranges do not overlap, so both blob differences are real. A small put pays a fixed sync;
a ~1 MB put (four 256 KiB pieces) got faster despite every piece now waiting for the disk, which
suggests 1.35 writes the pieces more efficiently than 1.34 did. Not investigated further — worth
telling upstream, since their note expected blobs only to get slower.

**Not tested:** cutting a phone's power to check the durability claim itself, and iOS. Chat
carries a patch for `@optimystic/rn-leveldb` on iOS under React Native 0.89 (no `RCTCxxBridge`);
health is on 0.82 and does not need it yet.

**Upgrade mechanics worth knowing.** A party upgrades together — an older release refuses a control
database 3.0 has migrated, so an old build cannot even run as a test install on a migrated device
without clearing its data. Optimystic 1.36.0 was already published; health pins 1.35.0 exactly,
since that is what sereus 3.0.2 was released against and `^1.35.0` would drift.

---

## Smaller findings

- **`RNFS.stat` cannot read a `content://` URI**; `RNFS.read` can. A document picker returns one, and
  `stat` fails with a Java NullPointerException naming nothing. Use the picker's reported size. (*Device*,
  `apps/mobile/src/data/backupArchiveRead.ts`)
- **A blob put inside a transaction that does not reference it loses its bytes** when the transaction
  ends, so put first, outside any transaction, then write the row. A put no row ever references is released after 24 hours.
  (`sereus/docs/strands/blobs.md` → "Put outside any transaction"; `apps/mobile/src/data/entryDocuments.ts`)
- **Bare Quereus on Hermes (2024–25) lost data;** Quereus inside an Optimystic strand via cadre-rn does
  not. The old investigation is in `docs/archive/`.
