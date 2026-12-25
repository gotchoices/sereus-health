# Quereus integration history (2025 – mid 2026)

> **Historical.** Moved out of `docs/STATUS.md` on 2026-12-24. It records the path from mock data to
> Quereus on a persistent `@quereus/store-rn` + `rn-leveldb` backend. That backend has since been
> replaced: health runs Quereus inside an Optimystic strand through `@serfab/cadre-rn`. Nothing here
> describes the current stack; it is kept for the reasoning and the dead ends.

## The section as it stood

**NOTE:** This section reflects a prior/legacy Quereus exploration. `apps/mobile` is now wired to use Quereus with a persistent store backend (`@quereus/store-rn` + `rn-leveldb`). Remaining work is adapter correctness, smoke suite validation, and hardening.

#### Quereus checklist (3 phases)

**Phase 1 — Prove `USE_QUEREUS = true` works (in-memory only).**

Goal: demonstrate stable CRUD + key reads using Quereus **memory** backend, with the UI unchanged.

- [ ] **Re-test Quereus on RN/Hermes (smoke suite)** (Android + Hermes):
  - [ ] **Insert/Select works**: INSERT then SELECT returns rows (no “data disappears”).
  - [ ] **Transactions work**: BEGIN → INSERT → COMMIT, then SELECT returns rows.
  - [ ] **No internal corruption**: no `primaryKeys.add is not a function` (or similar) during inserts.
  - [ ] **Nullable prepared statements**: `prepare().run([... , null , ...])` works for nullable columns (or confirm official workaround).
  - Reference: `docs/quereus-rn-issues.md` for prior repro notes.
- [ ] **Port the working legacy DB layer** into `apps/mobile/src/db/*`:
  - [ ] `index.ts` (singleton DB), `init.ts` (`ensureDatabaseInitialized()`), `schema.ts` (+ seeds)
  - [ ] `logEntries.ts`, `stats.ts`, `catalog.ts` (enough to satisfy current screens)
- [ ] **Dual-backend parity (minimal, end-to-end)** (keep screens unaware; `variant` remains mock-only):
  - [ ] `LogHistory`: Quereus-backed `getLogHistory()` + create/update/delete entry
  - [ ] `EditEntry`: Quereus-backed stats (`getTypeStats/getCategoryStats/getItemStats`) + load-by-id for edit/clone
  - [ ] `ConfigureCatalog` + `EditItem`/`EditBundle`: at least read paths; writes if needed for flows
- [ ] **UUID strategy (recommended to do now if low-friction)**:
  - [ ] Add a single ID helper (UUIDv4/ULID) and use it for all new writes in the Quereus-backed adapters.
  - [ ] Keep mock fixtures as-is unless parity is blocked.
- [ ] **Minimal in-app smoke flow (manual)**:
  - [ ] launch → LogHistory loads
  - [ ] create entry → appears in list
  - [ ] edit entry → persists in-memory
  - [ ] delete entry → disappears
  - [ ] restart app → confirm **expected** loss (in-memory) but no crashes

**Phase 2 — After upgrading to persistent Quereus.**

Goal: validate persistence + stability using a real persistent store backend.

- [x] **Persistence smoke suite**:
  - [x] create entry → restart app → entry still present
  - [x] update entry → restart app → update persists
  - [x] delete entry → restart app → deletion persists
- [x] **Seeding & catalog integrity (idempotency)**:
  - [x] **No duplicate seeds across launches**: cold start app 3x; `types/categories/items/bundles` counts remain stable (no growth).
  - [x] **Seed guard is correct**: confirm the “should we seed?” check reads from a persistent table and is not fooled by initialization order or schema detection (e.g. `schema()` vs `COUNT(*)`).
  - [x] **Constraints actually enforced**:
    - [x] `types.name` unique constraint prevents duplicates
    - [x] `(type_id, name)` uniqueness prevents duplicate categories per type
    - [x] `(category_id, name)` uniqueness prevents duplicate items per category
    - [x] Any observed duplicates have a clear explanation (e.g., different IDs inserted; constraints missing; seeds not matching constraints).
  - [x] **Index creation is idempotent**: verify schema/apply does not re-create indexes or tables on every launch.
- [ ] **Durability / recovery behavior**:
  - [ ] decide + implement UX if DB is not openable or appears corrupted (safe reset vs recover vs read-only mode).
- [ ] **Performance sanity**:
  - [ ] remove N+1 query patterns in the hottest paths (LogHistory list, catalog lists) if needed for real volumes.

#### React Native persistent store module (implemented): `@quereus/store-rn`

Goal: implement a React Native KV-store backend (LevelDB) that can be consumed by `@quereus/plugin-store`'s generic `StoreModule(KVStoreProvider)` without requiring changes to Quereus core or app code other than wiring/registration.

**Approach (preferred)**
- Create a new Quereus package: `quereus/packages/quereus-store-rn/`
  - Publish name: `@quereus/store-rn` (mirrors `@quereus/store-leveldb`, `@quereus/store-indexeddb`)
  - Runtime dependency: `react-native-leveldb` (and any adapter needed) + a minimal RN filesystem/path helper if required
- Implement `KVStore` + `KVStoreProvider` for React Native
- In the app, register the store module:
  - `db.registerVtabModule('store', new StoreModule(provider))`
  - `pragma default_vtab_module = 'store'`
  - Ensure schema is created with `default_vtab_module = 'store'` (or no explicit default + rely on pragma)

**Implementation checklist**
- [x] **Confirm Quereus side API surface**:
  - [x] `@quereus/plugin-store` exports `KVStore`, `KVStoreProvider`, `StoreModule` (RN uses `@quereus/plugin-store/common`)
  - [x] `StoreModule` + `StoreTable` require: ordered iteration with bounds, and atomic-ish `batch().write()`
- [x] **Pick the underlying RN LevelDB implementation**:
  - [x] Use `rn-leveldb` (fork with vendored LevelDB + WriteBatch support)
- [ ] **Define storage location policy (RN)**:
  - [ ] **Android**: internal app storage (e.g. `context.getFilesDir()` or `context.getNoBackupFilesDir()`)
  - [ ] **iOS**: app sandbox non-user-visible directory (e.g. `Library/Application Support/` or `Library/`), not Documents
  - [ ] Decide whether the DB should be included in OS backups (NoBackup vs backed-up)
  - [ ] Define the user-facing “DB reset” strategy (delete store directory)
- [x] **Implement `RNLevelDBStore implements KVStore`**:
  - [x] `open({ path, createIfMissing, errorIfExists })`
  - [x] `get/put/delete/has`
  - [x] `iterate({ gte/gt/lte/lt, reverse, limit })` with correct byte-lexicographic ordering
  - [x] `batch().put/delete/write/clear` (atomic via `WriteBatch`)
  - [x] `close()`
  - [x] `approximateCount()` (fallback count-by-iterate)
- [x] **Implement `RNLevelDBProvider implements KVStoreProvider`**:
  - [x] `getStore(schema, table, options?)` with stable mapping to per-table DB instance/path
  - [x] `getCatalogStore()` for DDL metadata
  - [x] `closeStore()` and `closeAll()`
  - [x] Use one LevelDB instance per table (simpler + matches Quereus expectations)
- [ ] **Add a minimal Node test harness for the provider/store package** (where possible)
  - [ ] If RN-only, ensure the logic is unit-testable (pure functions for key range checks, option parsing)
  - [ ] Add a small RN-side smoke test plan (manual) for: create table → insert → restart → data persists
- [x] **Wire into `apps/mobile` (post-package)**:
  - [x] Add dependency on `@quereus/store-rn`
  - [x] Switch Quereus schema default module to `store` for persistent mode (via pragma)
  - [x] Ensure first-run schema creation and seed logic runs on persistent tables
  - [x] Add a dev-only “Reset DB” action (optional) to delete the store path for debugging (Settings screen)

**Open questions (answer one at a time before coding)**
- [ ] Which RN LevelDB package + adapter is the target, and what APIs does it expose for iteration + batching?
- [x] Do we want the DB included in OS backups (default) or excluded (no-backup directory)?
  - Decision: **include in OS backups by default** (user data); rely on atomic batch semantics for crash consistency.
- [x] Should `@quereus/store-rn` support Node for tests?
  - Decision: **React Native only**. Node already has `@quereus/store-leveldb`.

**Next question (before coding):**
- [x] What will we use to compute the on-device base directory path in React Native (iOS Library/Application Support; Android filesDir)?
  - Decision: start with **`react-native-leveldb`'s built-in base directory** (iOS `NSDocumentDirectory`, Android `filesDir`). No extra path helper needed initially.
  - Note: if we later need finer control (e.g. Application Support vs Documents, or “no-backup”), we can introduce `react-native-fs` and/or an `install(docDir)` override upstream.

**Dependency packaging TODOs (rn-leveldb fork)**

- [ ] **Decide distribution strategy for the fork** (so consumers don’t depend on `prepare` running at install time):
  - [ ] Publish built artifacts to npm (recommended if we want “just works” installs)
  - [ ] Or: create GitHub release/tag that includes built `lib/` outputs
  - [ ] Or: change `"types"` to a committed source entrypoint (no generated `lib/` required)
- [ ] **Eliminate “missing LevelDB sources” installs** (Android CMake expects `cpp/leveldb/CMakeLists.txt`):
  - [ ] Avoid git submodules for LevelDB (vendor a snapshot under `cpp/leveldb/` or move to a fetch-on-build approach)
  - [ ] Or: ensure any GitHub distribution method includes the submodule contents (verify fresh clone + install builds Android)
  - [ ] Add a CI check in the fork: fail fast if `cpp/leveldb/CMakeLists.txt` is missing
  - [ ] Update fork README: call out that upstream uses a LevelDB submodule and what consumers must do if installing from source

**Phase 3 — Defer for later.**

- [ ] **Schema migrations / versioning plan** (and migration tests).
- [ ] **Hardening**: typed storage errors, parity tests, high-volume perf tests, import/export idempotency rules.

#### Spec gaps (not clearly required by current stories/specs)

These items are “engineering baseline” and may merit brief spec notes if you want them to be explicit requirements (otherwise they can be treated as implementation details):

- [ ] **UUID requirement**: specs currently describe IDs, but do not explicitly require UUIDv4/ULID for all entities.
- [ ] **Durability / corruption recovery UX**: no explicit requirement for what the app should do if local storage fails.
- [ ] **Performance targets**: no explicit “must remain fast at N entries” requirement (even a single sentence helps).
- [ ] **Migration posture**: stories/specs do not state how schema evolution should behave for existing users (defer OK, but call it out).

**Current Status:**
- **App runs with `USE_QUEREUS = true`** (Quereus + persistent store)
- **Quereus integration is IN PROGRESS** (remaining UI adapter bugs + broader smoke suite)
- CRUD + persistence verified for catalog + log entries; dev-only Reset DB tool is available

**Notes / prior issues** (see `docs/quereus-rn-issues.md` for details):
- Quereus’s in-memory backend previously showed RN/Hermes incompatibilities (transaction data loss / internal corruption). We are now bypassing that path by using the store-backed module.

**After Quereus RN Support is Fixed (follow-up checklist)**:
- [ ] **Remove/adjust any Quereus RN workarounds** (polyfills/patches) if no longer needed.
- [ ] **Enable + verify**: set `apps/mobile/src/db/config.ts` `USE_QUEREUS = true` and verify:
  - [ ] EditEntry stats queries work
  - [ ] LogHistory queries work
  - [ ] Catalog reads/writes work
  - [ ] Bundle expansion works
  - [ ] Quantifier values work
  - [ ] Basic CRUD is stable across app restarts

