# STATUS (mobile)

This checklist tracks spec review work for the **mobile** target. Treat it as the "what to validate next" list when stories shift.

## Current refactor focus

- **AI assistant** becomes the "universal adapter" for foreign inputs (spreadsheets, arbitrary files, images).
- App accepts only a **canonical import structure** (YAML and/or JSON) for direct import.
- First-run should support an **empty database** (no seed rows), with onboarding to import "popular catalogs" from `health.sereus.org`.

## Coming from the web target

Once a guest can write (`design/stories/web/02-provider.md`), the phone shows guest entries too and
needs the same rules as the web: an author label on entries that are not the viewer's, entries the
viewer may not alter opening read-only, and the owner able to delete a guest's entry but not edit it.
The web spec states them (`design/specs/web/global/general.md` → Who made an entry); the phone's
History and Edit Entry specs should adopt them when attribution lands.

## History shows times in the viewer's zone, not the entry's (found 2026-12-25)

`global/general.md` says History displays each entry "in their originating timezone … so times don't
shift when you travel", and the database has recorded `event_utc_offset_minutes` all along. But the
model dropped the field (`model/live/logHistory.ts` → `toEntry`) and `LogHistory.tsx` formats every
timestamp in the device's zone, so an entry made in Paris reads in whatever zone the phone is in now.
The model now carries `eventUtcOffsetMinutes`, contract-tested on both sides, with helpers
`originatingWallClock` and `formatUtcOffset` in `@serfab/health-core/util`. The phone still has to
use them in History (and the zone hint the consolidation describes).

## appeus staleness cannot see the phone's screens (found 2026-12-25)

`design/generated/mobile/meta/outputs.json` records each route's `output` relative to `apps/mobile/`
(`src/screens/LogHistory.tsx`), but `appeus/scripts/check-stale.sh` reads it relative to the project
root. So 12 routes report "missing output" and staleness is not really checked for the phone. The fix
is to prefix each `output` with `apps/mobile/`, as the web target's registry does.

## Specs to review/update (checklist)

### Domain contract (shared)

- [x] `design/specs/domain/import-export.md` — align with canonical YAML/JSON only; move "foreign formats" to assistant-mediated flow; confirm idempotency rules and identity keys for all entities.
- [x] `design/specs/domain/rules.md` — remove "first-run seed expectations"; add empty-first-run + onboarding expectations.
- [x] `design/specs/domain/logging.md` — confirm log-entry export/import contract remains consistent (CSV export for analysis is OK; import should be canonical only).
- [x] `design/specs/domain/taxonomy.md` — confirm terminology (Type/Category/Item/Bundle) matches story language and UI wording.
  - [x] **No CSV import in specs**: confirmed there is **no direct CSV import** path described anywhere in specs; foreign formats must be assistant-mediated into canonical YAML/JSON before preview/approval.

### Mobile global + navigation

- [x] `design/specs/mobile/navigation.md` — add/confirm routes for: GettingStarted/Onboarding, Assistant (config + chat), Import flows entrypoints.
- [x] `design/specs/mobile/global/general.md` — add guidance for empty states and onboarding entrypoints.
- [x] `design/specs/mobile/global/ui.md` — confirm empty-state patterns (CTA to import starter catalog, CTA to create first Type/Category).

### Mobile screens (UX contracts)

- [x] `design/specs/mobile/screens/log-history.md` — empty DB behavior: no log entries; prominent "Get started" CTA.
- [x] `design/specs/mobile/screens/edit-entry.md` and `design/specs/mobile/screens/edit-entry-wizard.md` — behavior when there are **no Types/Categories/Items** yet.
- [x] `design/specs/mobile/screens/configure-catalog.md` — first-run catalog creation path (create first Type/Category/Item) and/or "popular imports" entry.
- [x] `design/specs/mobile/screens/backup-restore.md` — clear local data should yield truly empty DB (no reseed); import/export canonical formats; preview-before-commit.
- [x] `design/specs/mobile/screens/settings.md` — links/entrypoints for Assistant config + GettingStarted + Backup & Import.
- [x] `design/specs/mobile/screens/sereus-connections.md` — verify how networking interacts with schema versioning + import/export.

### Mobile components (if needed)

- [x] `design/specs/mobile/components/index.md` — add component-level contracts for: empty-state panel, "import starter catalog" CTA, assistant action preview list.

## Non-spec checklist (things to consider during refactor)

- [x] **Story ordering/numbering**: decide whether assistant/import/export/backups should be earlier/later in the numbered story sequence.
- [x] **Seed removal migration**: decide how existing installs behave after removing seeds (do we wipe? do we keep old seed rows?).
- [ ] **Hosted starter catalogs**: define `health.sereus.org` starter catalog URLs, versioning, and compatibility guarantees.
- [x] **Security/privacy**: define where AI API keys are stored (device keychain/secure store), redaction rules, and user consent when uploading files/images.
  - [x] API key storage location: stored in device secure storage (Keychain/Keystore) — see `design/specs/mobile/screens/api-keys.md` and `design/specs/mobile/global/assistant/vercel-ai-sdk.md`.
- [ ] **Offline behavior**: assistant unavailable offline; ensure canonical import still works offline.
- [ ] **Test matrix**: empty DB flows, import idempotency, clear+import replace, assistant preview/approval, export CSV readability, export YAML re-import, whole-record archive round-trip (including onto a device with nothing else reachable), log-history restore leaving documents intact, and an interrupted backup leaving no file.

## Sereus / Optimystic Integration

### Documents attached to entries — schema version 2 (2026-12-23)

Documents are live: `log_entry_documents` in `schema.qsql`, bytes in the strand's blob service,
`SAPP_SCHEMA_VERSION` 1 → 2. Specs: `domain/documents.md`, `domain/import-export.md` (backup scopes
and the whole-record archive), `screens/edit-entry.md`, `screens/log-history.md`,
`global/general.md` · Documents and · Teaching Sereus's vocabulary. Stories: new `11-documents.md`,
amendments to 05, 06, 09, 10.

**Verified end to end on `emulator-5562` (H_Phone_API_37.1, debug build) — on a store created
fresh at schema 2, which turns out to matter; see the S7 finding below:**

- Schema version 2 applies on a fresh store with no complaint; strand found, `DB ready`, no errors.
  `SELECT … FROM log_entry_documents` runs (47–83 ms for a 30-row History page), which is what
  actually proves the table reached the applied schema.
- Attach: picker offers images + PDFs only (the YAML backups beside it are greyed out), blob put
  reports the right size, document row inserted. The log says `attached lab-report.pdf (698 B)`
  without "natively", confirming the JavaScript streaming path — `pathAccess()` is undefined on RN
  as expected.
- **Byte-identical round trip.** Original → chunked base64 read → blob put → strand storage → blob
  read → cache file came back with the same SHA-256 (`21db63ab…`).
- History shows the paperclip and count on line 2; the count query returns `rows=1` for the one
  entry that has a document.
- The entry shows `698 B · Only on this device` with the cloud-offline mark — the `unconfirmed`
  state, rendered calmly rather than as an error, which is the behaviour `global/general.md`
  · Documents requires.
- Opening hands the file to the platform share sheet.
- `npx tsc --noEmit` clean; `yarn lint` clean in every touched file (repo baseline of 10 pre-existing
  errors unchanged, none in new files); Metro bundles.

**One bug found and fixed in testing.** The cache file was named by the document's row id, so the
share sheet offered `692b0e41-….pdf` — a UUID in front of the user at exactly the moment they print,
save or send. Documents now live at `health-documents/<row id>/<display name>`: the directory carries
the uniqueness, the file carries the name. Verified: the share sheet says `lab-report.pdf`.

**NOT yet verified, and why:**

- **The 1 → 2 migration path: answered on the S7, and the answer is a constraint.** See
  "A schema change cannot land on a solo phone" below.
- **A second copy.** The keep mark's `elsewhere` branch cannot occur on a solo phone, so only the
  `unconfirmed` branch has run. Needs a cadron.
- **Backup with documents.** Specified in `import-export.md`; not implemented. Backup still writes
  catalog + logs only, so a whole-record backup does not yet carry documents.

### Documents in a backup — shipped and verified on the S7 (2026-12-23)

The whole-record archive `import-export.md` has promised since it was written. Verified end to end
on `478db6f0`:

- The scope choice appears ("What should the backup include?"), and the extension follows the
  CONTENTS, not the choice: whole record with documents → `sereus-health-record-….zip`; log history
  → `sereus-health-logs-….yaml` with `scope: log-history` and no documents section.
- **The archive written on Hermes passes the system `unzip -t`** — "No errors detected" — and the
  PDF inside is byte-identical to the original (same SHA-256).
- The manifest carries `scope: whole-record`, the entry lists its document by reference, and the
  `documents` section holds the metadata.

**No zip dependency.** The payload is PDFs and photographs, already compressed, so deflating them
would spend a phone's CPU for nothing. With compression off the container is small enough to write
(`packages/health-core/src/backup/zip.ts`, STORED only), and it is tested against the real `unzip`
rather than against itself — a test that re-read its own bytes would agree with its own mistakes.
`jszip` holds the whole archive in memory, which is wrong here; `react-native-zip-archive` is a
native build dependency for one mode of a format.

The advisory did not appear in this run, correctly: the document was already on the phone, so
`planDocumentCollection` reported nothing to collect. **The advisory path is therefore unverified
on a device** — it needs a document this phone does not hold, which needs a second machine.

### A regression sweep across the app (2026-12-24)

Every screen walked on the S7 (`478db6f0`, release build) after the core refactor, the documents
work and the fixes above. What passed:

- **Boot** clean, History rendering the imported entry with its document count badge.
- **Catalog**: create a Type, the duplicate-name rule, add an item, inline-create its category,
  and the item appearing under the new Type. (Three bugs found and fixed getting here — see above.)
- **Logging**: a new entry wrote `INSERT INTO log_entries` + `log_entry_items` and appeared at the
  top of History.
- **Edit**: the entry loaded with its item — the `items` field the new contract test pins — took a
  comment, and saved as delete-children / update-parent / re-insert.
- **Delete**: the full transaction including `DELETE FROM log_entry_documents`, correct on a strand
  that has the table.
- **Graphs**: `plottableItems` offered both items grouped by category, the series rendered, the
  graph saved and listed.
- **Reminders**: the inactivity interval set and stuck.
- **Assistant**: loads to its unconfigured state with no errors. Not exercised further — that needs
  an API key, which is the owner's.

**One cosmetic defect, not fixed:** a graph over "All time" labels its range `Dec 31 - Dec 23`.
`computeDateRange('all')` returns `start: '1970-01-01'`, which formats as Dec 31 **1969** in any
zone west of UTC. The data is right and the curve is right; only the label is nonsense. Worth
either formatting the epoch start as "All time" or clamping it to the first entry.

**Not reachable on a device here:** the schema-behind path. A fresh install founds its strand at
version 2, and the S7's record has been cleared since it last held version 1 data, so there is no
longer a device in that state to drive. The behaviour is covered by `src/db/schemaBehind.test.ts`
against a database built without the table; the UI copy itself is unverified on glass.

### Importing a whole-record archive (2026-12-23)

Import now reads a `.zip`: the index from the end of the file, `backup.yaml` from inside it, and
each document as its own ranged read. Entries restore first and documents after, because the
document rows reference the entries the import has just made or matched.

**Verified end to end on the S7** (`478db6f0`, release build): `pm clear`, import the archive
exported earlier, "Import Complete — Added: 2, Documents: 1 added". The restored `lab-report.pdf`
is listed on its entry at 698 B and opens. Re-exporting from the restored state produced a blob
byte-identical to the original under the same CID
(`bafkreibb3nr2x2ckbb7xzuirfrhyxb4bqlzd46eym4zklnk7awgkj4osxq`, sha2-256 verified against the
content), and the two manifests differ only in `exportedAtUtc`.

Two device-only faults this found, neither visible from a test:

- **`RNFS.stat` cannot read a `content://` URI.** The picker hands one back; `RNFS.read` opens it
  through the content resolver, but `stat` builds a `java.io.File` and fails with a Java
  NullPointerException from inside the bridge (`PromiseImpl.reject, parameter code`) that names
  nothing. The picker already reports the size, so the archive is opened with that instead. An
  error with no message costs more to chase than the call was ever worth.
- **A React state value read from an `Alert.alert` callback is a render stale.** The opened archive
  was put in `useState` and read in `performImport`; both happen inside one event-handler chain, so
  the read saw `null`. The entries restored and the documents silently did not — the only symptom
  was a missing line in the completion dialog. The archive is now passed as an argument, the way
  `backupData` already was. Anything set and read within a single chain of dialogs should be.

**Unrelated, found while running the suites: `test/unit/App.test.tsx` does not load.** It is the
template's "renders correctly" smoke test, and `App` now reaches the whole sereus stack, so
loading it walks a chain of untransformed ESM in `node_modules`:
`react-native-keyboard-controller` (native binding on import) → `react-native-vector-icons` →
`@react-native-async-storage/async-storage` → `@serfab/cadre-core`, which jest's resolver cannot
resolve at all. The first three each have a cheap fix (a local mock, a `transformIgnorePatterns`
entry, the package's own mock); the fourth is the real wall and means either teaching jest the
sereus stack or mocking `CadreService`. The other 14 tests pass. Worth deciding whether a test
that boots a node is worth having before paying for it.

### Storage permission, and what is left of the refactor (2026-12-23)

**Backup export now asks.** It wrote to Downloads without ever requesting
`WRITE_EXTERNAL_STORAGE`, so on Android 8 it failed with a raw `EACCES` naming a path.
`src/util/storagePermission.ts` asks first, and only where the question applies (API 28 and
below; from Android 10 scoped storage ignores the permission and the app must not ask about
something that is no longer the user's decision). The permission is declared explicitly in the
manifest with `maxSdkVersion="28"` rather than inherited from a dependency's merged manifest.

Verified on the S7: with both storage permissions revoked, export shows the system prompt
("Allow Sereus Health to access photos, media, and files?"), and Allow completes the export.
Note for testing: `READ_` and `WRITE_EXTERNAL_STORAGE` are one permission GROUP on Android 8, so
revoking only WRITE leaves the check passing. Revoke both to see the prompt.

**`test/stack` still duplicates the app's queries** — 24 shapes copy-pasted from `src/db` and
labelled by screen, with nothing checking they still match. The core now makes it fixable and it
is not yet fixed. One finding that changes the cost: **Node 24 strips TypeScript natively**, so a
plain `.mjs` harness can import the core's source — except that the core uses extensionless
relative imports, which Node's ESM resolver refuses. `tsx` resolves those. So this needs a runner
flag, not a build step, which is cheaper than the earlier note in this file implied.

**Still in the app and still wanting a key-value port** (eight AsyncStorage calls between them):
`sync/pendingChanges` (451 lines), `data/reminders`, `catalogImport`, `graphs`,
`assistantSettings`, `db/reset`. Chat's `DurableSlot` is the shape.

### Platform-agnostic core: the data layer restructured (2026-12-23)

`packages/health-core` now holds the query layer, the strand seam, the app model and the backup
domain module. The app keeps screens, components, pickers, the phone node and the platform I/O.

**One interface, two implementations, chosen once.** Every `if (!USE_QUEREUS) { …mock… }` is gone
from `data/` — 51 of them. `LogHistoryModel`, `CatalogModel`, `EntryEditorModel` and `GraphsModel`
each have a live implementation over the queries and a mock one over the design fixtures, with
`setHealthModel(…)` called once in `db/index.ts`. The shape is taleus's
(`packages/taleus-model`): "choosing an implementation is configuration, made once, outside every
screen".

**Contract tests are the point.** One suite per area runs against both implementations, with the
live side seeded from the very fixtures the mock answers from. They immediately pinned a divergence
that had been invisible for as long as it existed: the old mock's `getLogHistoryEntry` returned
null unconditionally while `getLogHistory` listed the same entry. Nothing could have caught it,
because there was no second implementation to compare against.

**One port, not N.** `StrandHost` replaced three informal seams (`setDatabaseProvider`, a direct
`cadreService.blobs()` import, and a hand-written `CadreLike` type in `pendingChanges`). Only
`database` is required; `ready`, `withBulkWrite`, `blobs`, `offlineQueue`, `commitDurability` and
the listeners are optional, because a target without a strand is a real target and not a broken
one — which matters more for health than for chat or taleus, health being designed to run alone.

**What moving the code turned up:**

- **Three `__DEV__` references** in `catalog`, `editItem` and `backup` — a React Native global that
  would have thrown the moment any of them ran under Node or in a browser. The core's `types: []`
  refused all three.
- **`CLEAR_ORDER` never gained `log_entry_documents`** when that table landed, so Replace-mode
  restore would have failed on the entries delete (the foreign keys are RESTRICT). My own omission
  from the documents work.
- **Four dead exports** in `data/editEntry.ts` — `createLogEntry`, `updateLogEntry`,
  `deleteLogEntry`, `getEditEntryStats` — with no callers anywhere. Deleted rather than carried.
- **A catalog could not be built by hand at all**, and the stub in Catalog's `+` was only the
  first of three reasons. Found by walking the path on an S7 rather than by reading it:
  1. There was no way to create a Type. Items, categories and bundles were all wired; Types were
     not, so a catalog could only ever arrive by import and "Start from scratch" was a dead end.
  2. With a Type created, the item and bundle editors offered `['Activity', 'Condition', 'Outcome']`
     — a literal — so a created Type could not be chosen and therefore could never be filled.
  3. With that fixed, the Category field could not be typed in *or* picked from. `EditItem`'s
     refresh effect compared `item.category`, a category **name**, against each option's `id`;
     nothing ever matched, and with `item.category` in the deps the effect re-ran on every
     keystroke and cleared the field. A category is required to save, so no item could be created
     by hand. The reset was redundant anyway — choosing a Type clears the category where it is
     chosen, and a name that does not exist yet is the point of inline creation.

  All three fixed and verified on the S7: create Type "Medication" → add item "Ibuprofen" →
  inline-create category "Painkillers" → save → it appears under Medication. The duplicate-name
  rule rejects "activity" against an existing "Activity".

**67 core tests** run in Node in a couple of seconds, against the 150 lines of app tests that
existed before any of this. `test/stack/bench.mjs`'s 24 copy-pasted queries can now be replaced by
importing the real ones — not yet done.

**Verified end to end on the S7 (`478db6f0`), fresh store:** boot clean, History reading through
`LogHistoryModel`, catalog import and entry creation writing through the core, the document-counts
query returning cleanly, and a backup exported through the moved domain module with its catalog,
its log entry and `eventUtcOffsetMinutes: -420` all intact.

Unrelated to the refactor: backup export needs `WRITE_EXTERNAL_STORAGE`, which Android 8 does not
grant automatically and the app does not request. It fails with `EACCES` and a dialog naming the
path. `adb shell pm grant org.sereus.health android.permission.WRITE_EXTERNAL_STORAGE` for testing;
the app should request it.

### Core refactor verified on the S7, fresh store (2026-12-23)

After clearing the S7's data (permission given), the refactored core was exercised end to end on
`478db6f0` against a strand founded at schema 2:

- Catalog import ran the core's writes: `INSERT INTO types / categories / items`.
- Creating an entry ran the core's `createLogEntryTx`: `INSERT INTO log_entries` and
  `INSERT INTO log_entry_items`.
- History read back through the core's `logEntries`, and the core's `catalog` reads (items for
  type, item and bundle usage counts) all ran.
- `SELECT … FROM log_entry_documents` returned `rows=0` **with no error** — the table exists on a
  store founded at v2, which is the direct contrast with the v1-store case below.
- `getItemDetail`'s debug line fired, confirming the `__DEV__` → `logger.debug` conversion works on
  Hermes.

So the moved query layer runs on a real phone, through Metro, over Optimystic — not only in Node.

Unrelated to the refactor, found while driving the UI: **Catalog's `+` is still a stub** ("Not
implemented — This will be generated in a later slice"), so a catalog cannot be created by hand on
a device. Import is the only route.

### A schema change cannot land on a solo phone (2026-12-23, S7 `478db6f0`)

Running the refactored app on an S7 that still held **schema v1** data answered the migration
question left open above, and not the way I expected.

What the device did, in order:

1. `Strand.AppSchemaVersion` was updated to 2 — twice, on two separate boots, each taking ~3.8 s.
2. `declare schema App { … }` ran and succeeded.
3. **No `apply schema App` ever ran.** `log_entry_documents` does not exist, and History's count
   query fails every boot with `RelationNotFoundError: Table 'log_entry_documents' not found in
   schema path: app`.

This is documented sereus behaviour, not a defect. `docs/strands/app-schema.md`: the version is
recorded **before** the apply, deliberately; an apply "needs the cohort because an apply that
changes anything writes the strand's catalog, which is a strand collection like any table", and
"the cohort case happens with offline mode on or off, because the catalog write is not an app
transaction, so the offline queue does not take it". The connect does not fail — it comes up on the
old schema and retries, which is the loop visible in the log.

A fresh install is not a migration: the emulator looked fine only because its data had been
cleared, so schema 2 was applied when its strand was founded.

**The cause was never established, and an earlier draft of this entry overstated it** ("an existing
strand with no reachable cadron can never gain a new table"). That was inferred from the doc, not
measured. What was actually observed is the list above; what was never observed is
`appSchemaState()` — health did not call it then — nor the `strand:app-schema-deferred` event, nor
the strand's member list.

The inference sits badly with observation 1. The doc says the version record defers the same way
the apply does, and that "a record or a version read that cannot reach the cohort waits for the
cohort". That write *succeeded*, twice, which argues the cohort **was** reachable. Two other
explanations are at least as live:

- Health runs `strandOfflineMode: 'offline'`, so `QueuedEntriesBlockSchemaChangeError` —
  `'waiting-for-queue'` — fits equally well, and that one clears when the queue drains. Transient,
  not permanent, and not a defect.
- This S7 had been through cadre, join and guest testing, so its record may have held members that
  no longer exist. `'waiting-for-cohort'` would then be correct behaviour rather than a bug; the
  doc frames that refusal as "a two-member strand whose other member is offline".

The record on that phone has been cleared several times since, so this cannot be checked after the
fact. See "A clean repro" below before filing anything upstream.

**Health has a real gap here, and the doc names it.** `StrandDatabase.appSchemaState()` returns
`'applied' | 'waiting-for-queue' | 'waiting-for-cohort' | 'failed'`, and the guidance is to "check
it before relying on new tables or columns".

**Fixed 2026-12-24.** `StrandHost.appSchemaState()` carries the answer and `newSchemaState()` maps
it to `ready | waiting | failed`; every site naming `log_entry_documents` asks first. Reading all
five sites found a second fault that nothing had exercised and that is worse than the logged error:
`deleteLogEntryTx` names the table *inside its transaction*, so on such a device the statement
throws, the transaction rolls back, and **an entry cannot be deleted at all**. `clearAllData` had
the same shape, which would have taken Replace-mode restore with it. Both are now covered by tests
that fail without their guards (`src/db/schemaBehind.test.ts`, against a database built without the
table — the shape such a device actually has).

What the user sees now: the Documents section says it is waiting for another machine instead of
offering an attach that cannot land, and Backup & Restore names the one migration a solo owner can
actually perform — export, Clear Local Data, import — which is lossless now that whole-record
import works. Written up as an obligation on the format in `domain/import-export.md` → "Backup as
the way a record moves formats".

**The repro was run on 2026-12-24, and the answer is that sereus is fine.** A sole-member strand
upgrades its App schema in place, immediately, with no deferral. Nothing to file.

Method, on s7b (`6a61c968`), with the tree patched so the two builds differ in exactly what
`91c8b1c` changed — the `log_entry_documents` table, its index, and `SAPP_SCHEMA_VERSION`:

1. Schema-1 build on cleared data. Strand founded: `App schema [start]: build declares 1, strand
   records 1, apply state applied`.
2. Created a Type, which is a real strand write. The offline queue went `depth 1` → `draining` →
   `depth 0` with no failures, so the commit landed — a cohort of one commits perfectly well.
3. Preconditions confirmed: queue empty, and Sereus Connections reporting "Your data is only on
   this device" with `My Keys (1)`. A genuinely single-member record.
4. Schema-2 build installed over it, data untouched.
5. Result: same strand id (`7eed7db4…`), `App schema [start]: build declares 2, strand records 2,
   apply state applied`. No `strand:app-schema-deferred`. Zero `RelationNotFoundError`.
6. Proof the table is real and not merely declared: attached a document and
   `INSERT INTO log_entry_documents` committed.

**So the S7's stuck record was not "a solo phone cannot upgrade".** That phone had been through
cadre, join and guest testing, so its record almost certainly held members that no longer existed,
and `waiting-for-cohort` was sereus behaving correctly — the strand really was missing members it
had been told about. The lesson is about test-device hygiene, and about not promoting an inference
to a defect.

**The guard stays, and is worth more than when it was written.** A multi-member record waiting on
an absent machine is a real and correct state, and health's behaviour in it was to throw
`RelationNotFoundError` once a boot and — the part nothing had exercised — to make entry delete and
clear-all fail inside their transactions. That was a genuine health bug on a genuine sereus state.
Its user-facing wording ("needs a cadron to be reachable at least once") is right for the case that
actually produces it.

The instrumentation that answered this stays too: `logAppSchema` on every strand open, and the
`strand:app-schema-deferred` handler that logs `waitingFor`. The question was unanswerable for a
day because nothing recorded either.

Nothing was lost: the stack's own note is that this failure "locks members out; it never loses
data", and that matches — every pre-existing entry still renders.

**Emulator notes.** The Gradle `installDebug` failed with a broken pipe, then adb install failed with
`Can't find service: package` and a `PackageManagerInternal.freeStorage` NPE: the system server had
half-restarted under the build's load (`sys.boot_completed=1` but `init.svc.bootanim=running`). A
cold boot (`-no-snapshot-load`) plus waiting for load average under 3 fixed it. Build first, wait for
idle, then `adb install` the APK directly rather than through Gradle.

**Do not hot-reload this app to test a change.** A Metro reload red-boxes with `Failed to install
Nitro: ReactApplicationContext.javaScriptContextHolder is null!` — `react-native-nitro-modules`
cannot be reinstalled into a live context. `adb shell am force-stop org.sereus.health` then start it
again; the new bundle is picked up on the fresh process.


### Stack upgrade — sereus 1.12 / optimystic 1.10.1 (2026-10-05)

`@serfab/cadre-core` + `@serfab/cadre-rn` **1.12.0**, `@optimystic/*` **1.10.1**, `@quereus/*`
**4.20.1**, `p2p-fret` **1.0.1**, with `@serfab/quereus-plugin-sereus` **1.12.0** newly pinned in
`resolutions` (cadre-core composes it; pinned so one version wins tree-wide). This releases the
deliberate `@optimystic/*` **1.8.1** pin from the 1.9 drone-pairing wave — cadre-core 1.12 requires
optimystic ^1.10.1, so the pin and the cadre version could not move independently. Typecheck is
clean and no API health calls was removed; `use-stack.sh`'s npm table was bumped to match (it had
drifted back to the 0.12 wave and would have silently downgraded the app on a `local` → `npm`
round-trip).

- **Formation responder is now automatic.** cadre-core 1.10 installs it in `start()`, backed by the
  party's `FormationInvite`/`FormationUsage` rows, so the post-start
  `initializeStrandSolicitation({ formationUsageRecorder: new ControlFormationUsageRecorder(…) })`
  call was dropped from `CadreService` per the 1.10 notes. That entry point is now only for
  customizing the responder. An always-on node can also answer a join while the inviter is offline.
- **OPEN — the Linux node must be upgraded to 1.12 before pairing.** Health was previously held at
  optimystic 1.8.1 specifically to match the verified drone; that match is now broken by design.
  See `docs/cadre-node-testing.md` → "Stack version notes".
- **A control-store wipe is required.** Observed on the emulator: a 1.9-era store fails to open on
  1.12 (`ALTER TABLE CadreControl.Revocation DROP CONSTRAINT RowIsGone` — the table module does not
  support it), and `doStart` then fails on every launch. `pm clear` and a re-found fixed it. The
  1.10–1.12 release notes announce no such migration, so this is ours to remember.
- Verified on `emulator-5562` after the wipe: node starts, owner genesis inserts the founding key,
  `publishStrand` and the strand attach both succeed, DB ready. Cold founding ~64 s **in a debug
  build on a loaded, memory-tight emulator** — not comparable to the 4.3 s / 11–16 s release-build
  figures below, and not a perf measurement.
- **Native SHA-256/512 + Ed25519 adopted** (`src/polyfills/native-crypto.js`, imported after the
  kit's polyfills). The kit's `crypto.subtle.digest` is pure-JS `@noble/hashes`; chat profiled 47%
  of all JS time in it, the JS thread blocked up to 43 s, 169 ms per Ed25519 verify on a Galaxy S7
  vs 0.72 ms native. Confirmed active on device: the boot audit reports
  `crypto.subtle.importKey native` (only this file installs it) and the file's own
  vector-check fallback warning never fired. Delete this file when the kit's
  `feat-rn-kit-native-digest` lands.
- **Kit strand helpers adopted**: `attachStrandWhenWritable` (so a first sync that outlasts its
  budget is no longer reported as a failed attach) and `retryAfterRestart` on both `publishStrand`
  calls (transient "Failed to get super-majority" only). Neither error path was exercised by the
  solo-phone boot above — they need a real second machine.
- **Not yet adopted** (available, no code change made): `strandReactivity` (1.12) for cross-machine
  change notifications, the four `@serfab/cadre-rn` phone-node subpaths (`key-store`, `node-local`,
  `phone-node`, `lifecycle`) that would replace much of `CadreService`'s hand-rolled boot, and
  `resolveStunServers` (1.11) in place of the empty `iceServers: []` rtcConfiguration.
- Carried forward from 1.9: cold founding measured slower on 1.9 (11–16 s vs 4.3 s on 1.8); not
  re-measured on 1.12.

### Drone-pairing readiness — cadre-core 1.9 (2026-10-01)

Per `cadre/feedback/apps/health-ready-for-drone-pairing.md`: `@serfab/cadre-core`/`cadre-rn` 1.9.0,
`@optimystic/*` pinned to **1.8.1** to match the verified drone (1.9.0 had been published since).
1.9 retired the strand peer book (FRET address hints replace it), so `strandPeers` was removed.
Owner-key hint now says `--pin-owner-key` + `--listen-for-seeds` (not `--owner`). The add-node
hint documents `/dns4/…/wss` (required by release/iOS builds) vs `/ip4/…/ws` (Android debug only).
Pairing shows the delivery reason and copyable seed on failure, and node rows show live
**Connected/Not connected** from the control node's libp2p `peer:connect`/`peer:disconnect`.
`connectToNode` logs a one-line `[pairing]` summary. Open item: cold founding measured slower on
1.9 (11–16 s vs 4.3 s on 1.8) on a freshly booted emulator. Not yet attributed.

### Stack upgrade — sereus 1.8 / optimystic 1.8 (2026-09-30)

`@serfab/cadre-core` 1.8.0, `@optimystic/*` 1.8.0, `@quereus/*` 4.20.0, `p2p-fret` 1.0.0, plus the new
**`@serfab/cadre-rn` 1.8.0** kit. Aligned with the RN reference app (`phone-node-config.ts`) and ser/chat:

- **Entry/Metro via the kit.** `index.js` imports `@serfab/cadre-rn/polyfills` first, then
  `/polyfills/webrtc` and `/boot-check`; `metro.config.js` wraps health's own settings in
  `withCadreMetro`. This replaced hand-rolled copies that lacked `WebSocket.bufferedAmount` (libp2p ws
  writes never complete — sereus#11) and abort reasons. One local patch remains
  (`src/polyfills/textdecoder-fatal.js`: RN 0.82's native TextDecoder rejects `{fatal:true}`) — worth
  upstreaming to the kit.
- **Native Noise crypto** (`network.noiseCrypto = buildNoiseCrypto(DEFAULT_NOISE_CRYPTO_MODE)`), which
  needs the native deps `react-native-quick-crypto`, `react-native-nitro-modules`,
  `react-native-quick-base64` (+ `@craftzdog/react-native-buffer`). Native rebuild + `pod install`.
- **Durable node-local stores** for `enrolledMachines`, `strandPeers`, `joinedStrands` (new since 1.4),
  alongside `trustedOwners`/`bootstrapPeers`. In-memory defaults forget peers across restarts (sereus#18).
- **Permissive dial gater** (`connectionGater: { denyDialMultiaddr: () => false }`): libp2p's RN build
  otherwise refuses `ws://` and private addresses — i.e. a Linux cadre node on the LAN.
- Storage provider takes cadre-core's scope key verbatim (control store is now `control-<party hex>`);
  `reset.ts` destroys it.
- **Wipe required:** a 1.8 node cannot open an earlier control store (new table, changed constraint,
  renamed store). Upgraded installs must clear app storage and re-form the party.
- Measured (x86_64 emulator, release build): cold founding **4.3 s** (1.5.0: 7.5 s), cold start → DB
  ready **9.8 s** (18 s); warm reopen 0.8 s.


### Stack upgrade — 0.12 wave (2026-09-02)

Upgraded from the 0.10 stack to the published **0.12** release so health can test a
Linux cadre node: `@serfab/cadre-core` 0.10→**0.12**, `@optimystic/*` 0.22→**0.27**,
`@quereus/*` 4.11→**4.18**, `p2p-fret` 0.6→**1.0.0-beta.4**. Removed `@serfab/strand-proto`
(deleted upstream — formation is now native in cadre-core), the two directly-declared
`@optimystic/quereus-plugin-*` deps (now composed inside cadre-core; kept in `resolutions`
to force one version), and `fast-text-encoding` (Hermes has native `TextEncoder`). Added
`@libp2p/websockets` + `@libp2p/circuit-relay-v2` + `@libp2p/webrtc` + `react-native-webrtc`
+ `@multiformats/multiaddr`, and pinned libp2p to the 0.12-tested versions
(`@libp2p/interface` 3.3.0, `libp2p` 3.3.11, `@libp2p/peer-id` 6.0.15, `@multiformats/multiaddr`
13.0.3, `@libp2p/peer-collections` 7.0.28, `@noble/hashes` 2.4.0 — the last two added to
`resolutions` to collapse duplicate copies that broke `dial()`/transport types).

Key API changes absorbed in `CadreService.ts`:
- **`StrandConfig.mode` ('bootstrap'|'networked') is GONE.** Solo/local commit is automatic;
  a strand no longer needs a teardown+re-add to "go networked". We found once with
  `founder: true` (gated on `@sereus/healthStrandFounded`), then re-open with `founder: false`.
- **`publishStrand(id, 'o')`** registers the strand in the control DB so a joining Linux node
  discovers + replicates it (done once on the founder path; re-attempted on connect).
- New node-local seams wired: `trustedOwners` + `bootstrapPeers` persistent stores (LevelDB
  `optimystic-node-local`) and `hibernation:{enabled:false}`.
- Transports now `[webSockets(), circuitRelayTransport(), webRTC()]` so a NAT'd phone can dial
  a relay-enabled drone and upgrade to a direct path. `metro.config.js` forces the Hermes-safe
  `browser` variants of `@libp2p/crypto` + `@libp2p/webrtc`; `index.js` calls
  `react-native-webrtc`'s `registerGlobals()`.

**Data wipe on upgrade:** pre-1.0 has no schema/data migration and 0.22→0.27 changed the
optimystic substrate. Existing installs must export → upgrade → Clear local data → re-import.

> **TODO — move identity + trust anchor into react-native-keychain (KeyStore seam).**
> Identity is still injected as `config.privateKey` (loaded from the control LevelDB via
> `loadOrCreateRNPeerKey`), and the trusted-owner anchor is plaintext LevelDB. The reference
> app uses cadre-core's `KeyStore` seam over a secure enclave (`SecureStoreKeyStore`) plus a
> secure-store-backed `PersistentTrustedOwnerStore`, so the identity key and the trust anchor
> it qualifies share one fate. Migrate both to `react-native-keychain` (already a dependency);
> handle existing installs (no persisted keychain identity → cold-start once). See the header
> comment in `src/services/CadreService.ts`.
>
> **Done 2026-12-17** by adopting the kit's phone node (see "Adopting the Sereus kits" below).

### Connect to a Linux cadre node (Step 3, partial — 2026-09-02)

Minimal drone-connect landed: **Sereus Connections → My Nodes (+)** opens a modal to enter a
node's bootstrap multiaddr (`cadreService.connectToNode`), which persists it
(`@sereus/bootstrapNodes`, applied as `controlNetwork.bootstrapNodes` on next start) and
live-dials it. The modal also exposes this device's **owner public key** (for the node's
out-of-band trust config) and the existing drone-seed path. See `docs/cadre-node-testing.md`
for how to stand up a cadre-cli drone or cadre-host and run an end-to-end replication test.
Still open: applying a drone-emitted seed in-app, relay reservation for phone reachability
(needed for guest invitations), and status probing.

### RN Compatibility (bundling)

- [x] `@serfab/cadre-core` loads in RN (Metro resolves)
- [x] `@optimystic/db-p2p` resolves (`react-native` export condition → `rn.js`, no TCP)
- [x] Node.js built-in shims for libp2p transitive deps (`os`, `net`, `tls`)
- [x] `@babel/runtime` ESM/CJS interop (`resolveRequest` forces CJS helpers)
- [x] `CadreService` singleton created (`src/services/CadreService.ts`)

### Known Quereus workarounds

- [x] **Scanning `DELETE ... WHERE <fk> = ?` tree-mutation bug** — **RESOLVED in Quereus 4.3.1**
  (upgraded 2026-07-08; the fix also closed the GROUP-BY duplicate-`id`-symbol bug). Reverted the
  drain-then-point-delete workarounds back to plain predicate `DELETE` in `updateLogEntry` +
  `deleteLogEntry` (`src/db/logEntries.ts`), and **verified end-to-end** by editing a log entry's time
  on the emulator (the exact flow that used to throw "Path is invalid due to mutation of the tree").
  Note: `upsertItem` (`src/db/catalog.ts`) uses point-delete-by-PK *reconciliation* (retire/update/insert),
  not a scanning-delete workaround — left as-is; `getItemsForType` (`src/db/stats.ts`) keeps its
  scalar-subquery form (clean, no revert needed). See `docs/archive/quereus-rn-issues-2025.md` §6.

### Step 1: Local-only node (app "just works")

CadreNode starts at app startup with auto-generated party ID.  Health data
is stored in a local optimystic strand via `addStrand()`.

**No authority key required for local storage.** `addStrand()` starts a strand
locally without writing to the control database.  Authority keys, CadrePeer
registration, and control-DB strand entries are deferred until Step 3
(adding a second node).

- [ ] `cadreService.start()` at app startup — fix runtime errors from `createLibp2pNode()`, `ControlDatabase.initialize()`
- [ ] Auto-generate party ID (UUID, persisted in AsyncStorage)
- [x] `addStrand()` with health sApp config (schema, sAppId) — creates strand libp2p node + StrandDatabase.  Strand is added with `mode: 'bootstrap'` so schema apply + DML route through the optimystic LOCAL transactor (no peers required).  Step 3 will need to restart the strand in `'networked'` mode when the first remote node is added (`StrandMode` is fixed per StrandDatabase instance).
- [ ] Health data reads/writes go through `StrandDatabase.getDatabase()` (Quereus + optimystic plugin)
- [x] Add `@optimystic/db-p2p-storage-rn` (v0.14, LevelDB-backed) — persistent storage via `LevelDBRawStorage` on top of the same `rn-leveldb` native module Quereus already uses
- [ ] Keep `rn-leveldb` (shared native module across both backends; `@quereus/plugin-react-native-leveldb` is now only used by Mode B in `db/config.ts`)
- [ ] Verify data persists across cold restarts (the host-app verification step called out in sereus ticket `wire-strand-storage-into-bootstrap-transactor`; look for `persistentStorage=true` in the strand-db init log to confirm wiring before re-running)
- [x] Persist node identity (Ed25519 private key → `optimystic-control` LevelDB via `loadOrCreateRNPeerKey` → reload via `config.privateKey`).  Secure-storage upgrade still pending (LevelDB on RN is sandboxed but not Keychain-grade).

### Step 2: Sereus Connections screen

Displays real party ID and this device's Peer ID.  My Keys is empty (no
authority key yet).  Add-node and invite-guest buttons disabled.

- [ ] Party ID: show full width (`numberOfLines={1}` with tail ellipsis), tap to copy
- [ ] This device: first node in My Nodes, status Online, Peer ID tap to copy
- [ ] My Keys: empty — guidance to add a key when ready for networking
- [ ] (+) for remote nodes and guests disabled until a key exists

### Step 3: Add public-IP drone node

First time the user adds a remote node, auto-create the authority key and
register everything in the control database.  This is also when the health
strand must be torn down and re-added in `mode: 'networked'` so the
optimystic plugin starts routing through the network transactor instead of
the bootstrap-local transactor.  `CadreService.ts` currently hard-codes
`'bootstrap'`; add a mode argument (or implicit transition based on
"first peer added") when wiring this step.

**First-time networking setup (triggered by "Add Node"):**

- [ ] Generate Ed25519 authority keypair; store private key in secure storage
- [ ] `ControlDatabase.insertAuthorityKey()` — bootstrap insert (no prior auth needed)
- [ ] `ControlDatabase.insertStrand()` — register health strand in control DB (signed)
- [ ] Insert this device into `CadrePeer` (signed)

**Enrollment:**

- [ ] `initializeSeedBootstrap(authorityPrivateKey)` → `createSeed()` → deliver via provider API → `deliverSeed(targetMultiaddr)`
- [ ] Drone appears in My Nodes from `CadrePeer` query
- [ ] Health data replicates (drone discovers strand from control DB)

### Step 3b: Claim a node by its code (1.14 upgrade, 2026-10-08)

- [x] Stack → cadre 1.14 / optimystic 1.12.1 (exact) / quereus 4.20.2 / p2p-fret 1.0.2.
      1.14 binds control signatures to the party: phone and drones must match.
- [x] `CadreService.claimNode(payload)` over `CadreNode.claimNode`; addresses persisted
      as bootstrap nodes on acceptance
- [x] Reusable kit in `src/cadre/` (code parsing, link inbox, scanner — candidates for cadre-rn)
- [x] Scan (react-native-vision-camera 4.7, as chat), paste (Add Node box takes code or
      address), Android `sereus-join:` link → approval prompt → claim
- [x] Emulator run (2026-10-09, debug build, after a data wipe — a 1.12 control DB does not
      open on 1.14 and no migration is planned): Android link → approval prompt → claim
      accepted in ~2 s → node restarted into the party, caught up from the phone and started
      the health strand; My Nodes shows it Connected.  Test node: local cadre-cli 1.14 with
      CADRE_CLAIM_SECRET, reached at 10.0.2.2.  (A run on a heavily loaded machine stalled
      after the claim: phone too slow to answer the node's sync requests.)
- [x] A code opened during first-run onboarding shows Sereus Connections over it
- [x] Plain `ws://` allowed in release builds (2026-10-10): Android `usesCleartextTraffic="true"`
      for every build type; iOS `NSAllowsArbitraryLoads=true` + `NSLocalNetworkUsageDescription`
      (iOS untested).  libp2p's Noise handshake against the pinned peer ID secures the link;
      the app's own HTTP must stay https by convention.  Hint/docs no longer say /wss is required.
- [x] Responsiveness with cadre nodes (2026-10-10).  Measured on the emulator: cold start
      ~18-21 s to DB ready with nodes up or down; ~11 s of it is strand catalog hydration
      (`listTables` on the strand's schema collection) waiting on dials to the node's strand
      peer before serving local blocks — upstream; a Node.js repro of the same flow re-opens
      in ~0.1-0.3 s, so not yet isolated.  App-side: the startup gate no longer holds the
      whole UI for the DB once a catalog has been seen (renders in ~1.4 s; screens show their
      own loading); Sereus Connections renders a last-known snapshot at once and never lets a
      read that gave up shrink the list.  Health uses no `db.watch()` yet (screens load on
      mount) — follow-up, with `strandReactivity` as chat does.
- [x] 1.15 wave (2026-10-12): cadre 1.15 / optimystic 1.13.0.  Fixes our optimystic#34:
      strand open 10.5-11.4 s -> 0.6-0.9 s on the emulator with the node up, down or
      restarted (Node repro 14 s -> 0.08 s).  Kit's native-crypto replaces our local copy.
      Node removal uses `removeMachine` (node stops itself when it hears); device icon from
      the signed `Profile`.  Wipe required (1.15 control schema change).
- [x] 1.17 wave (2026-10-19): cadre 1.17 / optimystic 1.15.0 / quereus 4.20.3 / p2p-fret 1.1.0.
      `getIdentityOwnerKey` gone (owner key now derived via `ed25519KeyPairFromLibp2p`; the kits
      moved to a separate owner key in a key-store slot — TODO consider adopting), strand rows need
      `FounderPeerId`, `removeMachine(peerId)` no longer handles owner keys.  Wipe required.
- [x] Query performance (2026-10-19, real backup: 172 items / 177 entries / 479 links).  Joined
      queries with a filter on the inner table planned as nested loops with a block read per row on
      the strand, and every block read gets costlier with each connected node (optimystic re-assembles
      the serving cohort per read).  Rewrote them as single-table scans (db/stats.ts, db/catalog.ts):
      Node harness 126-372 ms -> 2-9 ms regardless of nodes; emulator New entry 8.7-9.5 s -> 1.0-2.3 s
      (1-3 nodes), Catalog 2.0-2.2 s -> 0.7-2.3 s.  Writes: ~45 ms solo, 0.3-0.8 s with 2-3 nodes,
      1.5-2.5 s at 150 ms RTT.  Tools: src/db/perf.ts + test/perf/screen-timings.sh (HEALTH_PERF=1),
      tmp/query-perf harness.  Upstream: optimystic#44 (join plans), optimystic#45 (per-read routing).
      Workarounds tracked in docs/stack-workarounds.md (STACK-WORKAROUND markers) for back-out.
- [x] Node-scaling follow-ups on 1.18 (2026-10-23, tmp/query-perf-118):
      one node: the phone's strand connects ~50-60 s after a claim; until then writes stay on the
      phone, then catch up at once (no loss).  The per-read penalty starts with the FIRST connected
      node (corrected on optimystic#45).  Writes: 7 collections per entry -> 28/56/126 cluster requests
      for 1/2/3 nodes, ~8/8/12 RTTs per write (prepared streams serve only 20-30% of the concurrent
      per-collection requests); measurements added to optimystic#42, whose batching fix is blocked on
      a maintainer decision.  Phone-side background CPU in Node: <=1% idle and after reads at 0-3 nodes
      (not the cause of the device's wall-vs-query gap; confirm on the S7, 478db6f0, over USB).
- [x] 1.19 wave (2026-10-26): cadre 1.19 / optimystic 1.19.0 / quereus 4.20.3 / p2p-fret 1.2.1 (from
      1.17 / 1.15.0).  No API changes needed; stores written by 1.15 open without a wipe (emulator).
      Every machine of a party must run 1.19 together (block pushes between 1.19 and 1.18 are dropped).
      Brings optimystic#42 (one pend/commit per write: 2 nodes 56 -> 8 cluster requests), #44 (hash-join
      plans), #45/#40 (peer-record cache: reads flat with 1 node), #48, and sereus#51 (faster Hermes
      TextDecoder/structuredClone; S7 write 7.1-7.7 s -> 1.4-1.6 s with our patch, shipped version not yet
      timed) and sereus#52.  Node harness (tmp/query-perf-119): at 2 nodes after writes the join plans
      flip back to nested loops (20 -> 450-550 ms), reported on optimystic#44, so W1 stays.  Offline
      nodes: the first write after a restart waits ~20-40 s for the batched pend to give up on them, then
      succeeds (1.15 failed it after 24 s).
      S7 release build, 0/1/2/3 cadre-cli 1.19 nodes (USB): write 1.1-1.3 / 2.1-2.7 / 3.1-4.5 / 2.0-4.9 s
      (1.17: 4.4-4.8 / 9.3-11.8 / 19.5-23.5 / 41-49 s); History 1.2-1.3 / 1.2-1.4 / 1.3-1.5 / 1.3-1.6 s;
      New entry 1.3 / 1.5-1.6 / 1.75 / 1.8-1.9 s.  Levels off after 2 nodes: usable.  S7 debug solo write
      2.3-2.8 s (draft for sereus#51 in tmp/).  A cadre-cli 1.19 node crashed (uncaught yamux
      `StreamStateError` in sendGoAway) when the third node joined; not yet reproduced or reported.
      2026-10-27: two nodes restarting together each commit their CadrePeer self-record while alone,
      forking the block; every later CadrePeer write is rejected (content-digest-mismatch) and adding
      a node tears (index committed, table not).  Node-only repro, filed as sereus#53.  Also seen: a
      node removed on 1.19 stays in the phone's known strand members (consequence unproven, not filed).
- [x] Asynchronous saves + sync status (2026-10-28; specs: domain/cadre.md → Write Outcomes,
      global/async-activity.md → Sync status, sereus-connections.md → Sync).  Every write runs in one
      FIFO lane (`src/sync/writeLane.ts`); log-entry save/delete return at once and run in the
      background (`src/sync/pendingChanges.ts`), shown immediately in History by an overlay with
      per-entry markers, an app-wide status line and a Sync section on Sereus Connections; a refused
      save raises an alert.  Durability from cadre-core 1.19 (`commitDurability`, `strand:commit-held`).
      Interim journal + replay is STACK-WORKAROUND(W6), to be replaced by optimystic offline mode.
      Not yet: Re-enter for a not-saved entry (alert has OK only); markers for written-but-unsynced
      changes do not survive a restart (cadre-core keeps durability in memory); catalog/item/bundle
      editors still await their writes (now serialized through the lane).
      2026-11-02: with offline mode those editors' saves return at the local commit, as the spec
      asks, and keep their in-place validation, so they stay awaited; their queued changes are now
      followed as 'other' changes (counted as waiting, refusals reported, restored after a restart
      from the stack's queue and outcomes).
- [x] Offline mode (2026-10-29): cadre 1.19.1 / optimystic 1.20.1 / quereus 4.21.1.  Health strand
      runs in offline mode (`CadreNodeConfig.strandOffline`, journal in the strand's LevelDB);
      `src/sync/pendingChanges.ts` follows the stack's queue (`strand:offline-status`), W6 backed out.
      Generated `id` columns tagged `"optimystic.fresh"`.  S7 release build: solo save returns in
      ~0.2 s (local commit ~0.76 s); with 2 nodes 0.55-1.2 s, synced in 10-13 s; with nodes down a
      save commits locally in ~0.24 s, keeps its marker across a kill/restart, the app reopens in
      seconds, and the change drains 35 s after the nodes return.  sereus#53 still reproduces on
      1.19.1 (Node repro).
- [x] Stack bench + offline-mode costs (2026-10-30; `test/stack/`, Node only).  Offline mode
      costs a small transaction ~5x a synchronous one (68 vs 14 ms/row; 118 with a file journal) and
      drains at ~80 ms each, so bulk imports now run with the strand online (`withBulkWrite` →
      `CadreService.withStrandOnline`): S7 debug restore 178 s, vs ~7 min with offline mode on.  The
      Node sync time with 2 nodes is 0.5-1 s; on the S7 it is ~13 s: ~2 s to the local commit, ~2.7 s
      before the queue sends, ~5 s pend round, ~3.4 s commit round, the JS thread busy ~40% (block
      decoding in the kit's TextDecoder polyfill 2.4-2.8 s, peer-store localeCompare 0.8 s).  Offline
      mode also fails an autocommit insert ("Path is invalid due to mutation of the tree") with a
      journal that resolves immediately (repro in test/stack/repros) — filed optimystic#50.
      The S7's ~2.7 s before the queue sends is CPU, not a wait: block decoding in JS (~740 ms;
      RN storage reads bytes via getBuf + TextDecoder polyfill, rn-leveldb's getStr could do it
      natively) — filed optimystic#51 — plus structuredClone copies, cohort lookup and digests.
- [x] Sereus 1.20.0 / optimystic 1.23.0 / quereus 4.24.0 (2026-11-01).  Every machine moves
      together; the S7's cadre was wiped and restored (a cadre forked on 1.19.x stays forked).
      `CadreService` keeps one `LevelDBRawStorage` per scope (1.23 refuses a second read cache over
      one handle) and closes block stores, journals and the node-local store before their LevelDB
      handles on stop (each holds unflushed writes until closed).  Refusal text via cadre-core's
      `describeThrown`.  S7 release, 2 cadre-cli 1.20 nodes: save returns 0.33-0.42 s, local commit
      ~1.0 s, synced 5.8-7.0 s (was 10-13 s); restore of the backup 97 s solo.  Optimystic#50 and
      #51 fixed; W1 backed out (joins restored; docs/stack-workarounds.md → Backed out).
      Testing over USB needs every port a node listens on reversed, including its strand's
      ephemeral ports: with only the control ports, the phone joins the party but commits its
      strand alone (cohort 1), which the app correctly reports as synced.
- [x] Upstream leads from the stack bench (2026-11-02; filed sereus#56 and optimystic#53):
      after a claim the phone's strand stays unconnected ~60 s and commits alone (cohort 1,
      `knownAbsent: 0`, so offline mode does not hold the writes) — a failed `strand-addr` request
      is retried only after 60 s (`repros/strand-unconnected-repro.mjs`; same on 1.19.1); offline
      mode costs a small transaction ~4x online and grows with queue depth, half the CPU in
      `structuredClone` from `Tracker.tryGet` (`repros/offline-commit-cost-repro.mjs`).
      History's 8-9 s stall on the S7 is its item query: `log_entry_items … WHERE entry_id IN (31 ids)`
      plans as nested loops over a seq scan on the strand (Node: 60-125 ms vs 7 ms on memory tables;
      S7: 7.2 s), while the same joins without the IN stay ~16 ms — reported on optimystic#44; no app workaround.
- [ ] **Adopting the Sereus kits** (plan: `sereus-adoption.md`; started 2026-12-17).
  - [x] **M1, the phone node.** `CadreService` runs on `@serfab/cadre-rn`'s `createPhoneNode`:
        identity and owner key in the keychain (`keychainSecureStore`), the kit's node-local
        records and per-scope LevelDB (`health-` names, pinned in `test/unit/cadreNames.test.ts`),
        the saved start (party id, offline mode), and the health strand founded with `foundStrand`
        (closed; its member key lives in the published row, and each launch adopts it).  Removed:
        the hand-built identity, owner-key derivation, stores, storage provider, `@sereus/*`
        AsyncStorage keys and the bootstrap list.  An install from before shows
        `LegacyInstallError` on History (export, clear data, restore).  S7, fresh cadre with 2
        cadre-cli 2.5 nodes: first start 39 s (node 26 s, founding 12 s), relaunch 7.1 s (node
        4.9 s, strand 2.1 s); claims by link OK; saves synced 1.0-2.1 s after the local commit,
        cohort 3, stalls 0.7-0.9 s (old service this morning: 3.1-6 s, 1.1-1.5 s); offline save
        queued and drained 32 s after the nodes came back.  Pre-existing: `test/unit/App.test.tsx`
        fails to load (react-native-keyboard-controller not mocked under jest).
  - [x] **M2, cadre-client for the cadre screen.**  `createCadreClient(edgeNodeHost(phone))` in
        `src/cadre/client.ts`; Sereus Connections on `cadreStore` / `reachabilityStore`: presence
        dots, names after the host, claim after `inspectNodeCode`, `connectNode`, `createSeed`,
        `planRemoval` → `removeMachine`, owner keys (`listOwnerKeys`) with the owner key backup,
        relays and reachability, `invitable()` before a guest invitation.  The package's node-code
        inbox replaces health's (newest code wins).  Removed: `src/data/sereusConnections.ts` (W2),
        `src/cadre/nodeCode*.ts`, the service's claim / connect / remove / seed.  Found and fixed: a
        node rebuild (new relays) closed the strand's database under the app (History "Database is
        closed"); `CadreService` now re-attaches the strand on the rebuilt node and `db/index.ts`
        drops its handle.  S7: claim by link 32 s (node joined at 7 s); removal 46 s, node 5 told
        and stopped, closed strand re-keyed here; saves after it synced ~2 s, cohort 3; a cadre-cli
        node served as a relay ("Reachable through a relay" in 10 s), guest invitation minted;
        relay removed, strand re-attached 6.4 s after the rebuild and saves synced, cohort 3.
  - [x] **M3, lifecycle.**  The kit's background runner (`createBackgroundRunner` over
        `phoneNodeLifecycle(phone)`), started after the first start.  Hibernation closes the health
        strand's database on the same node, so `CadreService` drops it on `strand:hibernating` and
        wakes it (`wakeStrand`, then `getStrand`) on the next read or save and on the return to the
        foreground.  Sereus Connections → Sync says "Reconnecting…" while a resume settles and "Not
        connected" after one timed out (only with nodes); the status line adds "not connected" to
        waiting saves then.  S7: background 60 s → strand hibernated 2 s after leaving; back in front
        it woke in 1.9-3.8 s, History and Clone loaded, a save synced in 1.2 s, cohort 3.  Nodes
        stopped while in the background: no "degraded" (the runner never saw the control connection
        drop), the save queued ("1 waiting to sync") and drained 24 s after the nodes came back.  Not
        exercised: the runner's own cold start of a node the OS stopped in a live process.
  - [x] **M4, cadre membership** (2026-12-17).  Sereus
        Connections → My Keys (`src/cadre/CadreMembership.tsx`, words in `membershipWords.ts` after the
        reference app): owner keys listed, backup through the kit's `exportOwnerKey` (label, optional
        passphrase; cadre-client's export is a bare seed the kit cannot import: drafted
        `tmp/issue-cadre-client-owner-key-export-format.md`), import, removal with `planOwnerKeyRemoval`
        (dependents re-vouched); owner grants made (one-time 24 h, or a backup with no expiry), listed,
        withdrawn, redeemed; **Join another cadre** with an owner grant (`joinCadre`, progress, cancel,
        then the strand move and `dissolveFormerParty`, asking before discarding); the removed state
        (an alert app-wide, History's words, "Return to this app's own cadre" / "Start a new cadre",
        never restarting on its own).  `CadreService` holds the strand's re-attach while a join or
        dissolve switches cadres, carries the strand id record from the cadre it left, and refuses to
        found a second copy while the strand is still moving.  App-to-app join links wait on upstream
        (the link answer is a machine invitation; apps with strands need an owner grant, sereus ticket
        `decide-app-link-join-carries-ownership`).
        Checked on the second S7 (6a61c968) with node 7 as another app's cadre (`cadre start --owner`,
        `cadre enroll owner-grant`): fresh health cadre with data → join with the grant in 49 s
        (joining 9 s, moving 17 s, old cadre removed, done) → the same strand id open in the joined
        cadre, History shows the moved entry, My Keys lists node 7's key and this phone's ("health
        phone", the grant's label), relaunch stays in the joined cadre.
        Found and fixed: modals inside the scroll view were off-screen (now `Modal`); a long pasted
        code pushed the buttons off-screen (inputs capped); an open of the database racing a switch
        kept a closed handle (`db/index.ts` retries); a write during a brief background flap hit
        "Database is closed" (the strand's database closes before `strand:hibernating`), so the handle
        is now dropped on the runner's `background-connected` and a read or save waits for the
        hibernation, then wakes the strand.  That flap hibernated the strand for ~29 s, finishing
        after the app was back in front (drafted `tmp/issue-runner-hibernates-on-brief-background.md`).
        After the join on that first run, saves stayed queued (`waitingFor: "cohort"`) and the strand
        took 48-100 s to open, even after relaunches.  Not reproduced since: `test/stack/repros/
        join-move-sync-repro.mjs` (an edge node founds a closed strand, writes, joins a cadre-cli owner
        node's cadre with an owner grant, writes) gets the write held in 4.4 s, and a clean join on the
        same phone with the fixes above (fresh cadre, import, join in 77 s) opened the moved strand in
        2.5 s and a save synced in 2.8 s, cohort 2.  The stuck run had a write hit the closed database
        while the old cadre was removed, and a hibernation mid-way; if a stuck queue shows up again,
        that sequence is the lead.
        Not exercised on a phone yet: grants made / withdrawn / redeemed in the app, backup and import,
        owner key removal, and the removed state (needs a second owner device).
  - [ ] M5, invitations and sharing.
- [x] Sereus 2.5.0 / optimystic 1.34.0 / quereus 6.3.0 (2026-12-16).  No app code change.  Moved with
      it: libp2p pins (`libp2p` 3.5.4, `@libp2p/interface` 3.4.0, `@libp2p/peer-id` 6.0.19,
      `@libp2p/peer-collections` ^7.0.34, `@libp2p/webrtc` 6.0.33, as sereus 2.5's RN reference
      app), since optimystic >= 1.32 needs libp2p ^3.5.4.  Quereus 6: breaking only for storage
      modules (removed constraint-trust flags, `synthesizedPrimaryKey`); health has no `select *`
      (6.2 fixed its column order over joins).  Every machine of a party must run the same Quereus
      (transaction engine id).  Type-check clean, unit tests pass; test/stack on 2.5 (closed
      strand still refuses a stranger, open control still reads).  S7 in place from 2.1: app
      opened its database; both nodes started the strand only 3-5 min after restart.  S7 save
      timing (2026-12-17, clone + save from History): local commit ~0.2-1 s after the tap,
      synced 3.1-6 s, cohort 3, no strand errors (2.1: 3.0-4.0 s); JS stalls 1.1-1.5 s around
      each save (2.1: 1.5-1.8 s), one of 4.1 s as a clone opened, then 0.5-0.8 s stalls for a few
      seconds after synced.  Nodes restarted again: strand started in 50 s / 70 s (not the 3-5
      min of 12-16); a save right after still synced in ~5 s, cohort 3.  S21+ in place from 2.1,
      app and nodes 3/4 upgraded together: both nodes started the strand 35 s after launch, no
      errors; synced 0.65-0.76 s after the local commit, cohort 3 (2 on the first save, a minute
      after launch), stalls 0.2-0.28 s (2.1: 0.85-0.91 s, stalls 0.36-0.40 s).  New since 2.1,
      unused by health: party-private extension tables (2.3), `@serfab/cadre-notifier` (2.5).
- [x] iOS builds (2026-12-17).  PR #2 (merged): a Podfile hook makes glog's headers textual, so
      NitroModules 0.37 builds on RN 0.82 (margelo/nitro#1573; drop it at RN 0.84+), plus an
      unsigned simulator build in GitHub Actions on app PRs (~75 min on macos-15-intel).  Xcode
      older than 16.3 also needs an iOS 16 deployment target (NitroModules imports CxxStdlib);
      with it, the app built and launched to Welcome in an iPhone 16 simulator.  `apps/mobile` pins
      yarn 4.3.1 (`packageManager`) and `nodeLinker: node-modules` (`.yarnrc.yml`), so a fresh
      clone installs strictly (`--immutable`) without the parent folder's yarn config.
- [x] Sereus 2.1.0 / optimystic 1.31.0 / quereus 5.10.0 (2026-12-06).  Version bump only for health
      (2.1's breaking changes are in APIs health does not use: a seatless members-only join now
      rejects, cadre-client's invitation readiness, `PeerJoinBackfillConfig.responseTimeoutMs`).
      sereus#73 answered: in-place upgrade from a pre-2.0 closed strand is supported; 2.0.0
      re-offered a refused admission proof only every 15 min, 2.1 within seconds.  Snoop repro on
      2.1: stranger still refused.  In place from 2.0, phone and both nodes restarted together: S7
      synced 3.0-4.0 s (stall 1.5-1.8 s), S21+ 0.85-0.91 s (stall 0.36-0.40 s), cohort 3, no
      super-majority errors.  Not re-tested: an in-place upgrade from 1.25 (both phones were
      re-founded on 2.0).
- [x] Sereus 2.0.0 / optimystic 1.31.0 / quereus 5.8.0 (2026-12-01).  Version bump only for health
      (no moved cadre-rn API in use; cadre-client now on npm, pulled in by cadre-rn).  Breaking in
      2.0: a closed strand serves only its members' machines (sereus#69: the snoop repro now gets
      nothing; the open control still reads and writes), and every machine of a closed strand must
      run 2.0; optimystic >= 1.31 required.  test/stack on 2.0.  S21+ fresh cadre (2 cadre-cli 2.0
      nodes): restore 17 s; save synced 0.54-0.88 s, JS stall 0.16-0.31 s (1.25: ~1.0 s / ~0.5 s).
      S7 fresh cadre on 2.0: restore 84 s; synced 3.0-3.4 s, JS stall 1.5-1.7 s, cohort 3.
      **Upgrading the S7 in place from a 1.25 closed strand fails**: after phone and both nodes
      move to 2.0 every strand commit gets `Failed to get super-majority: 1/3 approvals (needed 3)`
      on all three machines, for 6+ minutes and across an app restart; the app cannot open its
      database.  Asked upstream whether in-place is supported (sereus#73; we expect export/restore).
      Test phones: wipe and re-found.  Quereus lenses (Beta) are Sereus's intended path for app-schema
      evolution but not built there yet (`feat-app-schema-migration-through-lenses`); nothing to report.
- [x] Save responsiveness (2026-11-28).  S21+ calibration (release, 2 nodes): restore 16 s (S7 84),
      save committed 0.22 s / synced ~1.0 s (S7 0.87 / ~3), History items 134 ms (S7 ~700), New
      Entry 181 ms (S7 ~950), JS stall per save ~0.5 s (S7 1.4-2.6 s).  Profile of a save (S7 debug,
      Metro): optimystic `peer-address-book` / `libp2p-key-network` re-parse multiaddrs and peer ids
      on every save (~2.2 s of ~12 s added, debug), History re-rendering and date formatting ~1.5 s,
      cadre-rn's Hermes polyfills ~0.6 s, RN WebSocket base64 ~0.4 s.  History fixed: one shared
      `Intl.DateTimeFormat` with a per-timestamp cache, memoized rows, and the save's preview put
      into the list instead of re-reading the entry (three queries, ~1.4 s on the S7).  S7 with
      History on screen: stall 2.2-2.6 -> 1.6-1.9 s (1.5-1.65 with History off screen), synced
      3.7-4.7 -> 3.2-3.6 s.  The rest is the stack's: optimystic#70 (~790 multiaddr parses and 48 peer-store merges per
      small commit; `test/stack/repros/address-parsing-count-repro.mjs`).
      History's header buttons and the row copy button now have accessibility labels.
      Note: on a closed strand a membership read (`Strand.MemberPeer`, ~0.4 s) recurs with its own
      ~2 s stall on the S7.
- [x] Health strand closed (2026-11-28).  Founded `'c'` with a member key (`generateStrandMemberKey`,
      kept in the node-local store and flushed before the publish); republish uses the same key.
      An install with an open strand from an earlier build stops with "clear the app data" (strand
      type is fixed at founding).  test/stack's bench founds closed too (`STRAND_TYPE=o` for open):
      load 69 vs 60 ms/row, a second node's first copy ~104 vs ~48 s, synced with 2 nodes
      0.36-0.77 vs 0.27-0.40 s.  S7 release, fresh cadre, 2 nodes: restore 84 s; save returns
      40-84 ms, local commit ~0.87 s, synced 2.95-3.5 s, cohort 3 (JS stalls 1.4-1.6 s); offline
      save kept its marker across a kill/restart and drained 36 s after the nodes returned.
      Closed is not private yet: a party never invited can read AND write a closed strand with its
      id and a node address (repro `test/stack/repros/closed-strand-snoop-repro.mjs`, filed
      sereus#69; allowlist admission is Sereus backlog `feat-strand-member-allowlist-admission`).
- [x] Sereus 1.25.0 / optimystic 1.30.0 / quereus 5.7.1 (2026-11-27).  `storage.provider` ->
      `storage.open(scope)`: one `levelDbNodeStorage` per scope (blocks, node-local key-value
      store, blob pieces); the offline journal is that storage's `kv` (same default prefix, so
      queued transactions carry over); `allotmentBytes` = the device default (2 GiB per network;
      LevelDB reports no free space).  Every machine of a party and of a strand must run 1.25.
      test/stack on 1.25 (`memoryNodeStorage`).  S7 upgrade in place from 1.24: data opened, a
      save queued under 1.24 kept its marker and drained once the nodes (cadre-cli 1.25 over
      their 1.24 data) returned.  **Slower than 1.24**, fresh cadre and upgraded alike: save
      returns ~0.2-0.29 s (was ~40 ms), local commit ~1.05-1.2 s, synced 4.0-5.1 s (was
      2.8-3.2 s), with a 2.3-2.9 s JS stall per save; not the allotment (same without it).
      Screens unchanged (History items ~0.65-0.75 s, New Entry ~0.94-0.98 s).  Cause not found yet.
- [x] Sereus 1.24.0 / optimystic 1.29.0 / quereus 5.6.1 (2026-11-23).  `SAppConfig.schemaVersion`
      (SAPP_SCHEMA_VERSION = 1 in CadreService; raise it with every schema.qsql change, noted in
      its header); `profile: 'transaction'` -> `nodeClass: 'device'`; W7 (Quereus pin) backed out,
      optimystic#66 fixed.  Every strand member must run 1.24 or later.  test/stack moved to 1.24.
      S7 release, fresh cadre, 2 cadre-cli 1.24 nodes via apps/mobile/test/device/node.sh: restore
      78 s; save returns ~40 ms, local commit 0.82-0.98 s, synced 2.8-3.2 s, cohort 3; History items
      0.65-0.71 s, New Entry item usage 0.92-1.04 s, Catalog counts ~0.3 s; nodes down -> save
      queued ("1 waiting to sync"), drained 56 s after the nodes returned.  Node bench: with one
      node the phone's strand connects and saves are held in ~0.5 s (was ~37 s; sereus#56).
- [x] Sereus 1.23.0 / optimystic 1.27.0 / quereus 5.4.0 (2026-11-16).  Version bump only: no app
      code change needed (no `db.watch`; `db.close()` not called inside a statement; no foreign
      key actions or enforcement; no case-insensitive/timespan/boolean/any columns; the one
      `limit` is always >= 2; schema types all registered).  Quereus pinned to 5.4.0
      (STACK-WORKAROUND W7): Sereus's `^5.4.0` admits 5.5.0, which drops an export optimystic 1.27
      imports, so a fresh install fails to load (cadre-cli 1.23 does not start).  S7 release,
      fresh cadre, 2 cadre-cli 1.23 nodes: restore 74 s; save returns ~40 ms, local commit
      ~0.8 s, synced 3.5-3.7 s (was 6.2-6.4 s), cohort 3; History items 0.64-0.70 s, New Entry
      item usage ~0.9-1.0 s, Catalog counts ~0.28 s.
- [x] Sereus 1.21.0 / optimystic 1.25.0 / quereus 4.25.0 (2026-11-03).  Version bump only; the
      S7's 1.20 stores and cadre open as they were, test nodes moved to cadre-cli 1.21 in place.
      Strand tables are now priced as `distributed` (optimystic 1.24): History's item query
      (`entry_id IN (…)`, optimystic#44) 7.2 s -> 0.73-0.79 s on the S7; New Entry and Catalog
      queries unchanged (item usage ~0.9 s, category counts ~0.27 s); saves unchanged (returns
      0.36-0.45 s, local commit 1.1-1.4 s, synced 6.2-6.4 s, cohort 3).
- [x] Device check of async saves on the S7 (2026-10-29 offline-mode build; 2026-11-01 on 1.20):
      nodes down → saves, an edit and a delete of still-local entries stay "on this device only"
      with markers; the app killed mid-save recovers each change (replayed before COMMIT, followed
      in the queue after); the queue drains when the nodes return; a refused save (dev link
      `health://perf/refuse`) raises the alert and stays "not saved" until dismissed in Sync.
      Fixed: a change killed between COMMIT and its tracking record lost its marker (the pre-commit
      journal now keeps the transaction id).
- [ ] In-app scanner on a real camera; uranus end to end (uranus must move to 1.17+)

### Step 4: Add private-IP drone node

Requires relay support (both phone and drone behind NAT).

- [ ] Blocked on upstream: phone→phone enrollment via `getRelayAddress()` + relay-routed multiaddr
- [ ] When available: create seed with relay address, deliver out-of-band

### Step 5: Strand guests

- [ ] `createOpenInvitation(sAppId)` → share via QR/link
- [ ] Accept incoming → `formStrand()`
- [ ] Guest appears in Strand Guests section

### Step 6: Status probing

- [ ] Probe Fret (DHT) on screen entry → Online / Unknown / Unreachable

- **Adopt the core's import-file reader** (2026-12-25). `@serfab/health-core` now decides what a file is
  from its content and imports all of it (`readImportFile` / `previewImportFile` / `commitImportFile`),
  per `import-export.md`. The phone still decides per screen: GettingStarted treats a file as a backup
  only when it has entries and cannot read a whole-record `.zip` at all; Backup & Restore detects an
  archive by its `.zip` name. Both screens should switch to the core's reader (a `ReadAt` over the
  picked file, as `backupArchiveRead.ts` already has). The two restore fixes made in the core the same
  day already reach the phone: a backup's preview on an empty record no longer reports every entry as
  skipped, and an entry with no items (a comment on its own) is restored rather than dropped.

